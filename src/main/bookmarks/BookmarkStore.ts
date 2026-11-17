import { MAX_BOOKMARKS, MAX_BOOKMARK_FOLDER_DEPTH, type BookmarkEntry } from '@shared/bookmarks'
import type { Database } from '../storage/database'
import { cleanTitle, isRecordable, likePattern, typedForm } from '../history/history-policy'

interface Row {
  id: unknown
  url: unknown
  title: unknown
  folder: unknown
}

/** Joins folder path segments in the `folder` column (names never hold control characters). */
const SEPARATOR = '\u001f'

/** A clean folder path: names cleaned, empty ones dropped, depth limited. */
export function cleanFolder(folder: readonly string[]): string[] {
  return folder
    .map((name) => cleanTitle(name))
    .filter((name) => name !== '')
    .slice(0, MAX_BOOKMARK_FOLDER_DEPTH)
}

function entryOf(row: Row): BookmarkEntry | null {
  const { id, url, title, folder } = row
  if (typeof id !== 'number' || typeof url !== 'string' || typeof title !== 'string') return null
  const path = typeof folder === 'string' && folder !== '' ? folder.split(SEPARATOR) : []
  return { id, url, title, folder: path }
}

/** A bookmark to add in bulk (from another browser or a backup). */
export interface BookmarkImport {
  url: string
  title: string
  folder: readonly string[]
  /** Identity in its source (Chrome's guid); a key already taken is skipped. */
  key?: string
}

/**
 * The bookmarks (table `bookmarks`), one list in the user's order; each has a
 * folder path ([] = top level). Websites only, like the history. Every change
 * is announced to the windows (bookmark bar, star, bookmarks page).
 */
export class BookmarkStore {
  private readonly listeners = new Set<(list: BookmarkEntry[]) => void>()

  constructor(
    private readonly db: Database,
    private readonly now: () => number = Date.now
  ) {}

  /** All bookmarks, in order. */
  list(): BookmarkEntry[] {
    const rows = this.db
      .prepare('SELECT id, url, title, folder FROM bookmarks ORDER BY position, id')
      .all() as unknown as Row[]
    return rows.map(entryOf).filter((entry) => entry !== null)
  }

  /** The bookmark of this exact address, or null. */
  find(url: string): BookmarkEntry | null {
    const row = this.db
      .prepare('SELECT id, url, title, folder FROM bookmarks WHERE url = ?')
      .get(url) as Row | undefined
    return row ? entryOf(row) : null
  }

  urlOf(id: number): string | null {
    const row = this.db.prepare('SELECT url FROM bookmarks WHERE id = ?').get(id) as
      { url?: unknown } | undefined
    return typeof row?.url === 'string' ? row.url : null
  }

  /** Adds a page at the end; the existing bookmark when it is already there; null when not allowed. */
  add(url: string, title: string): BookmarkEntry | null {
    if (!isRecordable(url)) return null
    const existing = this.find(url)
    if (existing) return existing
    if (this.count() >= MAX_BOOKMARKS) return null
    const name = cleanTitle(title) || typedForm(url).replace(/\/$/, '')
    const last = this.db.prepare('SELECT MAX(position) AS last FROM bookmarks').get() as
      { last?: unknown } | undefined
    const position = typeof last?.last === 'number' ? last.last + 1 : 0
    const result = this.db
      .prepare('INSERT INTO bookmarks (url, title, position, created_at) VALUES (?, ?, ?, ?)')
      .run(url, name, position, this.now())
    this.changed()
    return { id: Number(result.lastInsertRowid), url, title: name, folder: [] }
  }

  /**
   * Adds many bookmarks at the end, in order, in one transaction with one
   * announcement. Skipped: addresses already bookmarked, non-web addresses,
   * keys of `source` taken before (deleted ones stay deleted), and everything
   * past MAX_BOOKMARKS. Every key seen is remembered.
   */
  importMany(
    items: readonly BookmarkImport[],
    source: string | null = null
  ): { added: number; skipped: number } {
    const known = new Set(this.list().map((entry) => entry.url))
    let count = known.size
    const last = this.db.prepare('SELECT MAX(position) AS last FROM bookmarks').get() as
      { last?: unknown } | undefined
    let position = typeof last?.last === 'number' ? last.last + 1 : 0
    const insert = this.db.prepare(
      'INSERT INTO bookmarks (url, title, position, created_at, folder) VALUES (?, ?, ?, ?, ?)'
    )
    const seen = this.db.prepare(
      'SELECT 1 AS hit FROM bookmark_imports WHERE source = ? AND key = ?'
    )
    const remember = this.db.prepare(
      'INSERT OR IGNORE INTO bookmark_imports (source, key) VALUES (?, ?)'
    )
    let added = 0
    let skipped = 0
    const now = this.now()
    this.db.exec('BEGIN')
    try {
      for (const item of items) {
        // Full: nothing is remembered, so these come with a later import.
        if (count >= MAX_BOOKMARKS) {
          skipped++
          continue
        }
        if (source !== null && item.key !== undefined) {
          if (seen.get(source, item.key)) {
            skipped++
            continue
          }
          remember.run(source, item.key)
        }
        if (!isRecordable(item.url) || known.has(item.url)) {
          skipped++
          continue
        }
        const name = cleanTitle(item.title) || typedForm(item.url).replace(/\/$/, '')
        insert.run(item.url, name, position++, now, cleanFolder(item.folder).join(SEPARATOR))
        known.add(item.url)
        count++
        added++
      }
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    if (added > 0) this.changed()
    return { added, skipped }
  }

  /** Ctrl+D / the star: bookmarks the page, or removes its bookmark. Returns whether it is bookmarked now. */
  toggle(url: string, title: string): boolean {
    const existing = this.find(url)
    if (existing) {
      this.remove(existing.id)
      return false
    }
    return this.add(url, title) !== null
  }

  remove(id: number): boolean {
    const removed =
      Number(this.db.prepare('DELETE FROM bookmarks WHERE id = ?').run(id).changes) > 0
    if (removed) this.changed()
    return removed
  }

  /** A new name; an empty one is refused. */
  rename(id: number, title: string): boolean {
    const name = cleanTitle(title)
    if (name === '') return false
    const done =
      Number(this.db.prepare('UPDATE bookmarks SET title = ? WHERE id = ?').run(name, id).changes) >
      0
    if (done) this.changed()
    return done
  }

  /** Moves bookmark `id` to position `toIndex` (clamped). */
  move(id: number, toIndex: number): boolean {
    const ids = this.list().map((entry) => entry.id)
    const from = ids.indexOf(id)
    if (from === -1) return false
    const to = Math.max(0, Math.min(ids.length - 1, Math.floor(toIndex)))
    if (to === from) return true
    ids.splice(from, 1)
    ids.splice(to, 0, id)
    const update = this.db.prepare('UPDATE bookmarks SET position = ? WHERE id = ?')
    this.db.exec('BEGIN')
    try {
      ids.forEach((bookmarkId, position) => update.run(position, bookmarkId))
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    this.changed()
    return true
  }

  /** Bookmarks matching typed text: addresses starting with it first, then the rest in order. */
  suggest(text: string, limit: number): BookmarkEntry[] {
    const typed = text.trim().toLowerCase()
    if (typed === '') return []
    const rows = this.db
      .prepare(
        `SELECT id, url, title, folder FROM bookmarks
         WHERE url LIKE ? ESCAPE '\\' OR title LIKE ? ESCAPE '\\'
         ORDER BY position, id LIMIT 100`
      )
      .all(likePattern(typed), likePattern(typed)) as unknown as Row[]
    const entries = rows.map(entryOf).filter((entry) => entry !== null)
    const starts = (entry: BookmarkEntry): boolean =>
      typedForm(entry.url).toLowerCase().startsWith(typed)
    return [...entries.filter(starts), ...entries.filter((entry) => !starts(entry))].slice(0, limit)
  }

  subscribe(listener: (list: BookmarkEntry[]) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private count(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM bookmarks').get() as
      { n?: unknown } | undefined
    return typeof row?.n === 'number' ? row.n : 0
  }

  private changed(): void {
    const list = this.list()
    for (const listener of [...this.listeners]) {
      try {
        listener(list)
      } catch (error) {
        console.error('[bookmarks] A window could not update its bookmarks:', error)
      }
    }
  }
}
