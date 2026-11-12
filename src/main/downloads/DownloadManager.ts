import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { copyFile, rename, rm, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import type { DownloadItem, Session } from 'electron'
import { isDangerousFileName } from './dangerous-types'
import { isFolder, safeFileName, uniquePath } from './download-location'

/**
 * The single place where website downloads are handled (`will-download`).
 *
 * - Ordinary files: saved straight into the download folder from the
 *   settings, or Chromium's own save dialog asks (as before).
 * - Dangerous types (programs, scripts...): downloaded into a hidden folder
 *   inside the profile, never where the user would open them. When finished,
 *   the user is asked "Keep / Delete" (default: delete). Only "Keep" moves the
 *   file out; anything else (delete, closing the question, failure) removes it.
 *   Leftovers from a crash are removed at the next start.
 */

export interface DangerousDownload {
  /** Cleaned file name, e.g. "setup.exe". */
  fileName: string
  /** Where it comes from, e.g. "example.com" (shown to the user). */
  source: string
}

export interface DownloadManagerOptions {
  session: Session
  /** Hidden folder (inside the profile) for files waiting for the answer. */
  pendingDirectory: string
  /** Download folder from the settings; null = ask every time. */
  downloadDirectory: () => string | null
  /** Asks the user; true only for an explicit "Keep". */
  confirmKeep: (download: DangerousDownload) => Promise<boolean>
  /** OS save dialog for kept files when no download folder is set; null = cancelled. */
  chooseSavePath: (fileName: string) => Promise<string | null>
}

/**
 * At most this many dangerous downloads may be in progress or waiting for an
 * answer; more are cancelled, so a site cannot bury the user in questions.
 */
export const MAX_PENDING_DANGEROUS = 5

const UNKNOWN_SOURCE = 'bilinmeyen kaynak'

/** Host name shown in the question ("example.com"), never the full address. */
export function downloadSource(downloadUrl: string, pageUrl: string): string {
  for (const candidate of [downloadUrl, pageUrl]) {
    try {
      let url = new URL(candidate)
      // blob:https://example.com/<uuid> belongs to https://example.com
      if (url.protocol === 'blob:') url = new URL(url.pathname)
      if ((url.protocol === 'https:' || url.protocol === 'http:') && url.host !== '') {
        return url.host
      }
    } catch {
      // not a valid address; try the next one
    }
  }
  return UNKNOWN_SOURCE
}

/** Moves a file, also across drives (rename cannot do that). */
export async function moveFile(from: string, to: string): Promise<void> {
  try {
    await rename(from, to)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
    await copyFile(from, to)
    await unlink(from)
  }
}

export class DownloadManager {
  private nextId = 1
  private pendingDangerous = 0
  /** Questions are asked one after another, never several at once. */
  private questions: Promise<void> = Promise.resolve()

  constructor(private readonly options: DownloadManagerOptions) {}

  install(): void {
    this.clearPendingDirectory()
    this.options.session.on('will-download', (event, item, webContents) => {
      this.onWillDownload(event, item, webContents.getURL())
    })
  }

  /** Called on quit: unfinished dangerous downloads are not kept. */
  dispose(): void {
    this.clearPendingDirectory()
  }

  private onWillDownload(event: Electron.Event, item: DownloadItem, pageUrl: string): void {
    const fileName = safeFileName(item.getFilename())
    if (!isDangerousFileName(fileName)) {
      this.saveNormally(item, fileName)
      return
    }
    if (this.pendingDangerous >= MAX_PENDING_DANGEROUS) {
      console.warn('[downloads] Too many dangerous downloads at once; cancelled:', fileName)
      event.preventDefault()
      return
    }
    const folder = join(this.options.pendingDirectory, String(this.nextId++))
    try {
      mkdirSync(folder, { recursive: true })
    } catch (error) {
      console.error('[downloads] Could not create the pending folder; cancelled:', error)
      event.preventDefault()
      return
    }
    this.pendingDangerous++
    item.setSavePath(join(folder, fileName))
    const source = downloadSource(item.getURL(), pageUrl)
    item.once('done', (_event, state) => {
      if (state !== 'completed') {
        void this.release(folder)
        return
      }
      const path = item.getSavePath()
      this.questions = this.questions.then(() => this.decide(folder, path, { fileName, source }))
    })
  }

  private saveNormally(item: DownloadItem, fileName: string): void {
    const dir = this.options.downloadDirectory()
    if (dir === null) return // Chromium's save dialog asks the user
    if (!isFolder(dir)) {
      console.warn('[downloads] Download folder is missing; asking instead:', dir)
      return
    }
    item.setSavePath(uniquePath(dir, fileName, existsSync))
  }

  private async decide(folder: string, path: string, download: DangerousDownload): Promise<void> {
    try {
      if (!(await this.options.confirmKeep(download))) {
        console.info('[downloads] Dangerous download deleted by the user:', download.fileName)
        return
      }
      const target = await this.keepTarget(download.fileName)
      if (target === null) return
      await moveFile(path, target)
    } catch (error) {
      console.error('[downloads] Keeping a dangerous download failed; it is deleted:', error)
    } finally {
      await this.release(folder)
    }
  }

  private async keepTarget(fileName: string): Promise<string | null> {
    const dir = this.options.downloadDirectory()
    if (dir !== null && isFolder(dir)) return uniquePath(dir, fileName, existsSync)
    return this.options.chooseSavePath(fileName)
  }

  private async release(folder: string): Promise<void> {
    this.pendingDangerous--
    try {
      await rm(folder, { recursive: true, force: true, maxRetries: 3 })
    } catch (error) {
      console.warn('[downloads] Could not remove a pending download:', error)
    }
  }

  private clearPendingDirectory(): void {
    try {
      rmSync(this.options.pendingDirectory, { recursive: true, force: true, maxRetries: 3 })
    } catch (error) {
      console.warn('[downloads] Could not clear pending downloads:', error)
    }
  }
}
