import { readFile, stat } from 'node:fs/promises'
import type { BookmarkImportResult } from '@shared/bookmarks'
import type { BookmarkImport, BookmarkStore } from './BookmarkStore'
import {
  MAX_BOOKMARK_FILE_BYTES,
  chromeBookmarksFrom,
  chromeBookmarksPath,
  chromeLocalStatePath,
  htmlBookmarksFrom
} from './import-sources'

/** Name under which Chrome's items are remembered (bookmark_imports.source). */
const CHROME = 'chrome'

export interface BookmarkImporterDeps {
  store: Pick<BookmarkStore, 'importMany'>
  /** %LOCALAPPDATA% (Chrome keeps its profiles there). */
  localAppData: string
  /** Asks for a bookmarks HTML file (OS dialog); null: cancelled. */
  chooseHtmlFile: (parent: unknown) => Promise<string | null>
  /** Whether Teneke follows Chrome (setting chromeBookmarksFollow). */
  following: () => boolean
  /** File reading (tests replace it). Rejects ENOENT for a missing file. */
  read?: (path: string) => Promise<string>
}

/** Reads a whole text file, refusing anything that is not a file or is too large. */
async function readLimited(path: string): Promise<string> {
  const info = await stat(path)
  if (!info.isFile() || info.size > MAX_BOOKMARK_FILE_BYTES) throw new Error('Not a bookmarks file')
  return readFile(path, 'utf8')
}

const missing = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'

/**
 * Takes bookmarks from Chrome (its own file: one way, Chrome -> Teneke, so
 * Chrome's file is never written) or from a bookmarks HTML file. Adds only:
 * bookmarks already here are left alone, and a Chrome bookmark deleted in
 * Teneke does not come back (its guid is remembered).
 */
export class BookmarkImporter {
  private readonly read: (path: string) => Promise<string>
  private running: Promise<BookmarkImportResult> | null = null

  constructor(private readonly deps: BookmarkImporterDeps) {
    this.read = deps.read ?? readLimited
  }

  /** Adds Chrome's bookmarks that were never taken before. */
  fromChrome(): Promise<BookmarkImportResult> {
    // One at a time (a click while the startup check runs).
    this.running ??= this.readChrome().finally(() => {
      this.running = null
    })
    return this.running
  }

  /** On startup, when following Chrome: takes what Chrome got since last time. */
  async followAtStartup(): Promise<void> {
    if (!this.deps.following()) return
    const result = await this.fromChrome()
    if (!result.ok) console.warn('[bookmarks] Chrome bookmarks not read:', result.reason)
    else if (result.added > 0) console.info(`[bookmarks] ${String(result.added)} new from Chrome`)
  }

  /** Asks for a bookmarks HTML file and adds its bookmarks. */
  async fromHtmlFile(parent: unknown): Promise<BookmarkImportResult> {
    const path = await this.deps.chooseHtmlFile(parent)
    if (path === null) return { ok: false, reason: 'canceled' }
    let items: BookmarkImport[] | null
    try {
      items = htmlBookmarksFrom(await this.read(path))
    } catch (error) {
      console.warn('[bookmarks] The bookmarks file could not be read:', error)
      return { ok: false, reason: 'unreadable' }
    }
    if (items === null) return { ok: false, reason: 'unreadable' }
    return { ok: true, ...this.deps.store.importMany(items) }
  }

  private async readChrome(): Promise<BookmarkImportResult> {
    let localState: string | null = null
    try {
      localState = await this.read(chromeLocalStatePath(this.deps.localAppData))
    } catch {
      // No state file: the default profile.
    }
    let text: string
    try {
      text = await this.read(chromeBookmarksPath(this.deps.localAppData, localState))
    } catch (error) {
      if (missing(error)) return { ok: false, reason: 'not-found' }
      console.warn('[bookmarks] Chrome bookmarks file could not be read:', error)
      return { ok: false, reason: 'unreadable' }
    }
    const items = chromeBookmarksFrom(text)
    if (items === null) return { ok: false, reason: 'unreadable' }
    return { ok: true, ...this.deps.store.importMany(items, CHROME) }
  }
}
