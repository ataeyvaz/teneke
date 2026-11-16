import { MAX_READING_ENTRIES, type ReadingEntry } from '@shared/reading-list'
import type { Database } from '../storage/database'
import { cleanTitle, isRecordable, typedForm } from '../history/history-policy'

interface Row {
  id: unknown
  url: unknown
  title: unknown
  added_at: unknown
  read_at: unknown
}

function entryOf(row: Row): ReadingEntry | null {
  const { id, url, title, added_at: addedAt, read_at: readAt } = row
  if (
    typeof id !== 'number' ||
    typeof url !== 'string' ||
    typeof title !== 'string' ||
    typeof addedAt !== 'number'
  ) {
    return null
  }
  return { id, url, title, addedAt, read: typeof readAt === 'number' }
}

/**
 * The reading list (table `reading_list`): pages saved to read later, newest
 * first. Websites only, like bookmarks. Every change is announced to the
 * windows.
 */
export class ReadingListStore {
  private readonly listeners = new Set<(list: ReadingEntry[]) => void>()

  constructor(
    private readonly db: Database,
    private readonly now: () => number = Date.now
  ) {}

  /** All entries, newest first. */
  list(): ReadingEntry[] {
    const rows = this.db
      .prepare(
        'SELECT id, url, title, added_at, read_at FROM reading_list ORDER BY added_at DESC, id DESC'
      )
      .all() as unknown as Row[]
    return rows.map(entryOf).filter((entry) => entry !== null)
  }

  has(url: string): boolean {
    return this.db.prepare('SELECT 1 FROM reading_list WHERE url = ?').get(url) !== undefined
  }

  urlOf(id: number): string | null {
    const row = this.db.prepare('SELECT url FROM reading_list WHERE id = ?').get(id) as
      { url?: unknown } | undefined
    return typeof row?.url === 'string' ? row.url : null
  }

  /**
   * Adds a page (newest first). A page already on the list moves to the top
   * as unread. False when the page cannot be saved (not a website) or the
   * list is full.
   */
  add(url: string, title: string): boolean {
    if (!isRecordable(url)) return false
    const name = cleanTitle(title) || typedForm(url).replace(/\/$/, '')
    if (this.has(url)) {
      this.db
        .prepare('UPDATE reading_list SET title = ?, added_at = ?, read_at = NULL WHERE url = ?')
        .run(name, this.now(), url)
    } else {
      if (this.count() >= MAX_READING_ENTRIES) return false
      this.db
        .prepare('INSERT INTO reading_list (url, title, added_at) VALUES (?, ?, ?)')
        .run(url, name, this.now())
    }
    this.changed()
    return true
  }

  /** Marks an entry read or unread. */
  setRead(id: number, read: boolean): boolean {
    const done =
      Number(
        this.db
          .prepare('UPDATE reading_list SET read_at = ? WHERE id = ?')
          .run(read ? this.now() : null, id).changes
      ) > 0
    if (done) this.changed()
    return done
  }

  remove(id: number): boolean {
    const removed =
      Number(this.db.prepare('DELETE FROM reading_list WHERE id = ?').run(id).changes) > 0
    if (removed) this.changed()
    return removed
  }

  /** Removes every entry already read. */
  clearRead(): number {
    const removed = Number(
      this.db.prepare('DELETE FROM reading_list WHERE read_at IS NOT NULL').run().changes
    )
    if (removed > 0) this.changed()
    return removed
  }

  subscribe(listener: (list: ReadingEntry[]) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private count(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM reading_list').get() as
      { n?: unknown } | undefined
    return typeof row?.n === 'number' ? row.n : 0
  }

  private changed(): void {
    const list = this.list()
    for (const listener of [...this.listeners]) {
      try {
        listener(list)
      } catch (error) {
        console.error('[reading list] A window could not update its list:', error)
      }
    }
  }
}
