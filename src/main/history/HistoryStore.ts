import type { HistoryCursor, HistoryEntry, HistoryPage, HistoryTextMatch } from '@shared/history'
import { fold, ftsQuery, snippetOf } from './page-text'
import type { Database } from '../storage/database'
import { cleanTitle, isRecordable, likePattern, SAME_VISIT_MS, typedForm } from './history-policy'

interface Row {
  id: unknown
  url: unknown
  title: unknown
  visited_at: unknown
}

function entryOf(row: Row): HistoryEntry | null {
  const { id, url, title, visited_at: visitedAt } = row
  if (
    typeof id !== 'number' ||
    typeof url !== 'string' ||
    typeof title !== 'string' ||
    typeof visitedAt !== 'number'
  ) {
    return null
  }
  return { id, url, title, visitedAt }
}

/** A suggestion candidate: one address, however often it was visited. */
export interface HistoryMatch {
  /** The newest visit of the address (opened by this id). */
  id: number
  url: string
  title: string
  visits: number
  lastVisit: number
}

/**
 * The browsing history (table `history`, one row per visit). Only websites
 * are stored (history-policy.ts); the private window never writes here.
 */
export class HistoryStore {
  constructor(
    private readonly db: Database,
    private readonly now: () => number = Date.now
  ) {}

  /**
   * Records a visit and returns its id, or null when the address is not
   * recorded. Visiting the newest visit's address again soon (a reload)
   * moves that visit forward instead of adding another.
   */
  addVisit(url: string, title: string): number | null {
    if (!isRecordable(url)) return null
    const at = this.now()
    const clean = cleanTitle(title)
    const last = this.db
      .prepare(
        'SELECT id, url, title, visited_at FROM history ORDER BY visited_at DESC, id DESC LIMIT 1'
      )
      .get() as Row | undefined
    const newest = last ? entryOf(last) : null
    if (newest && newest.url === url && at - newest.visitedAt < SAME_VISIT_MS) {
      this.db
        .prepare('UPDATE history SET visited_at = ?, title = ? WHERE id = ?')
        .run(at, clean === '' ? newest.title : clean, newest.id)
      return newest.id
    }
    const result = this.db
      .prepare('INSERT INTO history (url, title, visited_at) VALUES (?, ?, ?)')
      .run(url, clean, at)
    return Number(result.lastInsertRowid)
  }

  /** The page's title arrived after the visit was recorded. */
  setTitle(id: number, title: string): void {
    const clean = cleanTitle(title)
    if (clean === '') return
    this.db.prepare('UPDATE history SET title = ? WHERE id = ?').run(clean, id)
  }

  /** Newest first; `query` matches the address or the title; `after` continues a list. */
  list(query: string, after: HistoryCursor | null, limit: number): HistoryPage {
    const text = query.trim()
    const where: string[] = []
    const values: (string | number)[] = []
    if (text !== '') {
      where.push("(url LIKE ? ESCAPE '\\' OR title LIKE ? ESCAPE '\\')")
      values.push(likePattern(text), likePattern(text))
    }
    if (after) {
      where.push('(visited_at < ? OR (visited_at = ? AND id < ?))')
      values.push(after.visitedAt, after.visitedAt, after.id)
    }
    const rows = this.db
      .prepare(
        `SELECT id, url, title, visited_at FROM history
         ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
         ORDER BY visited_at DESC, id DESC LIMIT ?`
      )
      .all(...values, limit + 1) as unknown as Row[]
    const entries = rows.map(entryOf).filter((entry) => entry !== null)
    const more = entries.length > limit
    const page = entries.slice(0, limit)
    const last = page.at(-1)
    return {
      entries: page,
      more,
      next: more && last ? { visitedAt: last.visitedAt, id: last.id } : null
    }
  }

  /** The address of visit `id`, or null. */
  urlOf(id: number): string | null {
    const row = this.db.prepare('SELECT url FROM history WHERE id = ?').get(id) as
      { url?: unknown } | undefined
    return typeof row?.url === 'string' ? row.url : null
  }

  remove(id: number): boolean {
    return Number(this.db.prepare('DELETE FROM history WHERE id = ?').run(id).changes) > 0
  }

  clear(): void {
    // The text first (one statement), so the history trigger finds nothing to do.
    this.db.exec('DELETE FROM page_text')
    this.db.exec('DELETE FROM history')
  }

  /**
   * Keeps the text of a visited page (replacing an older copy). Only for
   * addresses in the history: the text leaves with their last visit.
   */
  savePageText(url: string, title: string, body: string): boolean {
    if (
      this.db.prepare('SELECT 1 AS found FROM history WHERE url = ? LIMIT 1').get(url) === undefined
    ) {
      return false
    }
    const clean = cleanTitle(title)
    this.db.exec('BEGIN')
    try {
      this.db.prepare('DELETE FROM page_text WHERE url = ?').run(url)
      const result = this.db
        .prepare('INSERT INTO page_text (url, title, body, saved_at) VALUES (?, ?, ?, ?)')
        .run(url, clean, body, this.now())
      this.db
        .prepare('INSERT INTO page_text_index (rowid, title, body) VALUES (?, ?, ?)')
        .run(Number(result.lastInsertRowid), fold(clean), fold(body))
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    return true
  }

  /** Visited pages whose title or text has every word of `query`, best first. */
  searchText(query: string, limit: number): HistoryTextMatch[] {
    const match = ftsQuery(query)
    if (match === null) return []
    const rows = this.db
      .prepare(
        `SELECT p.url AS url, p.title AS title, p.body AS body,
           (SELECT id FROM history h WHERE h.url = p.url ORDER BY visited_at DESC, id DESC LIMIT 1) AS id,
           (SELECT MAX(visited_at) FROM history h WHERE h.url = p.url) AS visited_at
         FROM page_text_index i JOIN page_text p ON p.id = i.rowid
         WHERE page_text_index MATCH ?
         ORDER BY rank LIMIT ?`
      )
      .all(match, limit) as {
      url: unknown
      title: unknown
      body: unknown
      id: unknown
      visited_at: unknown
    }[]
    const matches: HistoryTextMatch[] = []
    for (const row of rows) {
      if (
        typeof row.url !== 'string' ||
        typeof row.title !== 'string' ||
        typeof row.body !== 'string' ||
        typeof row.id !== 'number' ||
        typeof row.visited_at !== 'number'
      ) {
        continue
      }
      matches.push({
        id: row.id,
        url: row.url,
        title: row.title,
        snippet: snippetOf(row.body, query),
        visitedAt: row.visited_at
      })
    }
    return matches
  }

  /** Forgets every kept page text (the setting was turned off). */
  clearPageText(): void {
    this.db.exec('DELETE FROM page_text')
  }

  /** Origins ("https://example.com:8080") of the pages visited since `cutoff` (fire button). */
  originsSince(cutoff: number): string[] {
    const rows = this.db
      .prepare('SELECT DISTINCT url FROM history WHERE visited_at >= ?')
      .all(cutoff) as { url?: unknown }[]
    const origins = new Set<string>()
    for (const row of rows) {
      if (typeof row.url !== 'string') continue
      try {
        const url = new URL(row.url)
        if (url.hostname !== '') origins.add(url.origin)
      } catch {
        // A stored address that does not parse has no site data to find.
      }
    }
    return [...origins]
  }

  /** Deletes visits since `cutoff` (fire button); returns how many. */
  removeSince(cutoff: number): number {
    return Number(this.db.prepare('DELETE FROM history WHERE visited_at >= ?').run(cutoff).changes)
  }

  /** Deletes visits older than `cutoff`; returns how many. */
  prune(cutoff: number): number {
    return Number(this.db.prepare('DELETE FROM history WHERE visited_at < ?').run(cutoff).changes)
  }

  /**
   * Addresses for the address bar while typing: those whose typed form
   * ("example.com/...") starts with `text` first, then other matches in the
   * address or title; frequent and recent ones before the rest.
   */
  suggest(text: string, limit: number): HistoryMatch[] {
    const typed = text.trim().toLowerCase()
    if (typed === '') return []
    const rows = this.db
      .prepare(
        `SELECT MAX(id) AS id, url, MAX(visited_at) AS last_visit, COUNT(*) AS visits,
                (SELECT title FROM history h2 WHERE h2.url = h1.url ORDER BY visited_at DESC LIMIT 1) AS title
         FROM history h1
         WHERE url LIKE ? ESCAPE '\\' OR title LIKE ? ESCAPE '\\'
         GROUP BY url ORDER BY last_visit DESC LIMIT 200`
      )
      .all(likePattern(typed), likePattern(typed)) as {
      id: unknown
      url: unknown
      title: unknown
      last_visit: unknown
      visits: unknown
    }[]
    const matches: (HistoryMatch & { prefix: boolean })[] = []
    for (const row of rows) {
      if (
        typeof row.id !== 'number' ||
        typeof row.url !== 'string' ||
        typeof row.last_visit !== 'number' ||
        typeof row.visits !== 'number'
      ) {
        continue
      }
      matches.push({
        id: row.id,
        url: row.url,
        title: typeof row.title === 'string' ? row.title : '',
        visits: row.visits,
        lastVisit: row.last_visit,
        prefix: typedForm(row.url).toLowerCase().startsWith(typed)
      })
    }
    matches.sort(
      (a, b) =>
        Number(b.prefix) - Number(a.prefix) || b.visits - a.visits || b.lastVisit - a.lastVisit
    )
    return matches.slice(0, limit).map(({ prefix: _prefix, ...match }) => match)
  }
}
