import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { copyFile, rename, rm, unlink } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { DownloadItem, Session } from 'electron'
import type { DownloadAction, DownloadEntry, DownloadStatus } from '@shared/ipc'
import { isDangerousFileName } from './dangerous-types'
import { isFolder, safeFileName, uniquePath } from './download-location'

/**
 * The single place where website downloads are handled (`will-download`).
 *
 * - Ordinary files: saved straight into the download folder from the
 *   settings, or Chromium's own save dialog asks (as before).
 * - Program / script types: downloaded into a hidden folder inside the
 *   profile, never where the user would open them. When finished, the user is
 *   told what kind of file it is and decides "Keep / Delete" (Teneke does not
 *   scan the content, it only looks at the type). Only "Keep" moves the file
 *   out; anything else (delete, closing the question, failure) removes it.
 *   Leftovers from a crash are removed at the next start.
 * - Every download is listed (this session only) for the downloads panel:
 *   size, speed, times; pause / resume / cancel; open / show in folder. The
 *   UI only ever names a download by its id; paths never leave this class.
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
  /** shell.openPath: opens a file with its Windows program; '' on success. */
  openPath: (path: string) => Promise<string>
  /** shell.showItemInFolder. */
  showItemInFolder: (path: string) => void
  /** How often (ms) list changes are pushed at most; 0 = immediately (tests). */
  updateInterval?: number
  now?: () => number
}

/**
 * At most this many dangerous downloads may be in progress or waiting for an
 * answer; more are cancelled, so a site cannot bury the user in questions.
 */
export const MAX_PENDING_DANGEROUS = 5

/** The list keeps this many downloads; the oldest finished ones drop off. */
export const MAX_LISTED_DOWNLOADS = 100

const DEFAULT_UPDATE_INTERVAL = 500
const UNKNOWN_SOURCE = 'bilinmeyen kaynak'
const RUNNING: ReadonlySet<DownloadStatus> = new Set(['progressing', 'paused', 'awaiting'])

/** Host name shown to the user ("example.com"), never the full address. */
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

interface Tracked {
  entry: DownloadEntry
  item: DownloadItem
  /** Where the finished file is (set only once it is usable). */
  path: string | null
}

type Listener = (list: DownloadEntry[]) => void

export class DownloadManager {
  private nextId = 1
  private pendingDangerous = 0
  /** Questions are asked one after another, never several at once. */
  private questions: Promise<void> = Promise.resolve()
  /** In start order (oldest first). */
  private readonly downloads = new Map<number, Tracked>()
  private readonly listeners = new Set<Listener>()
  private pushTimer: NodeJS.Timeout | null = null
  private pushPending = false
  private readonly updateInterval: number
  private readonly now: () => number

  constructor(private readonly options: DownloadManagerOptions) {
    this.updateInterval = options.updateInterval ?? DEFAULT_UPDATE_INTERVAL
    this.now = options.now ?? Date.now
  }

  install(): void {
    this.clearPendingDirectory()
    this.watch(this.options.session)
  }

  /** Downloads of another websites' session (a private window) are handled the same way. */
  watch(session: Session): void {
    session.on('will-download', (event, item, webContents) => {
      this.onWillDownload(event, item, webContents.getURL())
    })
  }

  /** Called on quit: unfinished dangerous downloads are not kept. */
  dispose(): void {
    if (this.pushTimer !== null) clearTimeout(this.pushTimer)
    this.pushTimer = null
    this.clearPendingDirectory()
  }

  /** All listed downloads, newest first (copies). */
  list(): DownloadEntry[] {
    return [...this.downloads.values()].reverse().map((tracked) => ({ ...tracked.entry }))
  }

  /** Called with the full list on every change (at most every `updateInterval`). */
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /**
   * Runs a panel action on one download. False when the id is unknown or the
   * action does not fit its state (e.g. opening an unfinished file) or the
   * file is gone.
   */
  async act(action: DownloadAction, id: number): Promise<boolean> {
    const tracked = this.downloads.get(id)
    if (!tracked) return false
    const { entry, item } = tracked
    switch (action) {
      case 'pause':
        if (entry.status !== 'progressing') return false
        item.pause()
        entry.status = 'paused'
        entry.bytesPerSecond = 0
        break
      case 'resume':
        if (entry.status !== 'paused' && !(entry.status === 'interrupted' && entry.canResume)) {
          return false
        }
        item.resume()
        entry.status = 'progressing'
        break
      case 'cancel':
        if (entry.status !== 'progressing' && entry.status !== 'paused') return false
        item.cancel() // 'done' follows with 'cancelled'
        return true
      case 'open': {
        const path = this.usablePath(tracked)
        if (path === null) return false
        const error = await this.options.openPath(path)
        if (error !== '') console.warn('[downloads] Opening a download failed:', error)
        return error === ''
      }
      case 'show': {
        const path = this.usablePath(tracked)
        if (path === null) return false
        this.options.showItemInFolder(path)
        return true
      }
      case 'remove':
        if (RUNNING.has(entry.status)) return false
        this.downloads.delete(id)
        break
    }
    this.changed()
    return true
  }

  /** Removes every finished download from the list (the files stay). */
  clearFinished(): void {
    for (const [id, tracked] of this.downloads) {
      if (!RUNNING.has(tracked.entry.status)) this.downloads.delete(id)
    }
    this.changed()
  }

  private onWillDownload(event: Electron.Event, item: DownloadItem, pageUrl: string): void {
    const fileName = safeFileName(item.getFilename())
    const source = downloadSource(item.getURL(), pageUrl)
    const isProgram = isDangerousFileName(fileName)
    let pendingFolder: string | null = null
    if (isProgram) {
      pendingFolder = this.holdDangerous(event, item, fileName)
      if (pendingFolder === null) return
    } else {
      this.saveNormally(item, fileName)
    }
    const tracked = this.track(item, fileName, source, isProgram)

    item.on('updated', (_event, state) => {
      const { entry } = tracked
      this.readProgress(tracked)
      if (state === 'interrupted') {
        entry.status = 'interrupted'
        entry.canResume = item.canResume()
      } else {
        entry.status = item.isPaused() ? 'paused' : 'progressing'
        entry.canResume = false
      }
      this.changed()
    })
    item.once('done', (_event, state) => {
      const { entry } = tracked
      this.readProgress(tracked)
      entry.bytesPerSecond = 0
      entry.endedAt = this.now()
      entry.canResume = false
      if (pendingFolder === null) {
        entry.status = state
        if (state === 'completed') tracked.path = item.getSavePath()
      } else if (state === 'completed') {
        entry.status = 'awaiting'
        const path = item.getSavePath()
        const folder = pendingFolder
        this.questions = this.questions.then(() => this.decide(folder, path, tracked))
      } else {
        entry.status = state
        void this.release(pendingFolder)
      }
      this.changed()
    })
    this.changed()
  }

  /** Puts a dangerous download into its own pending folder; null = cancelled. */
  private holdDangerous(
    event: Electron.Event,
    item: DownloadItem,
    fileName: string
  ): string | null {
    if (this.pendingDangerous >= MAX_PENDING_DANGEROUS) {
      console.warn('[downloads] Too many dangerous downloads at once; cancelled:', fileName)
      event.preventDefault()
      return null
    }
    const folder = join(this.options.pendingDirectory, String(this.nextId))
    try {
      mkdirSync(folder, { recursive: true })
    } catch (error) {
      console.error('[downloads] Could not create the pending folder; cancelled:', error)
      event.preventDefault()
      return null
    }
    this.pendingDangerous++
    item.setSavePath(join(folder, fileName))
    return folder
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

  private track(item: DownloadItem, fileName: string, source: string, isProgram: boolean): Tracked {
    const id = this.nextId++
    const startSeconds = item.getStartTime()
    const tracked: Tracked = {
      item,
      path: null,
      entry: {
        id,
        fileName,
        source,
        status: 'progressing',
        receivedBytes: 0,
        totalBytes: item.getTotalBytes(),
        bytesPerSecond: 0,
        startedAt: startSeconds > 0 ? Math.round(startSeconds * 1000) : this.now(),
        endedAt: null,
        isProgram,
        canResume: false
      }
    }
    this.downloads.set(id, tracked)
    this.trimList()
    return tracked
  }

  private readProgress({ entry, item }: Tracked): void {
    entry.receivedBytes = item.getReceivedBytes()
    entry.totalBytes = item.getTotalBytes()
    entry.bytesPerSecond = item.getCurrentBytesPerSecond()
    // With "ask every time" the save dialog may rename the file.
    const savePath = item.getSavePath()
    if (!entry.isProgram && savePath !== '') entry.fileName = basename(savePath)
  }

  private trimList(): void {
    for (const [id, tracked] of this.downloads) {
      if (this.downloads.size <= MAX_LISTED_DOWNLOADS) return
      if (!RUNNING.has(tracked.entry.status)) this.downloads.delete(id)
    }
  }

  /** The finished file, if it is still where it was saved. */
  private usablePath(tracked: Tracked): string | null {
    if (tracked.entry.status !== 'completed' || tracked.path === null) return null
    if (!existsSync(tracked.path)) {
      console.warn('[downloads] The file was moved or deleted:', tracked.entry.fileName)
      return null
    }
    return tracked.path
  }

  private async decide(folder: string, path: string, tracked: Tracked): Promise<void> {
    const { entry } = tracked
    let kept = false
    try {
      const keep = await this.options.confirmKeep({
        fileName: entry.fileName,
        source: entry.source
      })
      if (!keep) {
        console.info('[downloads] Program file deleted by the user:', entry.fileName)
        return
      }
      const target = await this.keepTarget(entry.fileName)
      if (target === null) return
      await moveFile(path, target)
      tracked.path = target
      entry.fileName = basename(target)
      kept = true
    } catch (error) {
      console.error('[downloads] Keeping a program file failed; it is deleted:', error)
    } finally {
      entry.status = kept ? 'completed' : 'deleted'
      await this.release(folder)
      this.changed()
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

  /** Pushes the list now, then at most once per `updateInterval`. */
  private changed(): void {
    if (this.updateInterval === 0) {
      this.push()
      return
    }
    if (this.pushTimer !== null) {
      this.pushPending = true
      return
    }
    this.push()
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null
      if (this.pushPending) {
        this.pushPending = false
        this.changed()
      }
    }, this.updateInterval)
  }

  private push(): void {
    if (this.listeners.size === 0) return
    const list = this.list()
    for (const listener of this.listeners) {
      try {
        listener(list)
      } catch (error) {
        console.error('[downloads] A list listener failed:', error)
      }
    }
  }
}
