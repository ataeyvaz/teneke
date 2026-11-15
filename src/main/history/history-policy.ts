/**
 * What goes into the history, and for how long. Pure, unit tested.
 */

/** Longer addresses are not recorded (they are usually tracking or data blobs). */
export const MAX_HISTORY_URL_LENGTH = 4096
/** Longer titles are cut. */
export const MAX_HISTORY_TITLE_LENGTH = 500
/**
 * Visiting the address of the newest visit again within this time (a reload,
 * going back and forth) updates that visit instead of adding another one.
 */
export const SAME_VISIT_MS = 30 * 60 * 1000

const DAY_MS = 24 * 60 * 60 * 1000

/** Websites only: no start page, no blank page, no internal or local pages. */
export function isRecordable(url: string): boolean {
  if (url.length > MAX_HISTORY_URL_LENGTH) return false
  try {
    const { protocol, username, password } = new URL(url)
    return (protocol === 'https:' || protocol === 'http:') && username === '' && password === ''
  } catch {
    return false
  }
}

/** Only the fragment (#section) changed: the same page, not a new visit. */
export function isFragmentChange(from: string | null, to: string): boolean {
  if (from === null) return false
  try {
    const a = new URL(from)
    const b = new URL(to)
    a.hash = ''
    b.hash = ''
    return a.href === b.href && from !== to
  } catch {
    return false
  }
}

/** A page title as stored: no control characters, single spaces, bounded. */
export function cleanTitle(title: string): string {
  return title
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_HISTORY_TITLE_LENGTH)
}

/** Visits older than this are deleted (null: keep everything). */
export function historyCutoff(days: number, now: number): number | null {
  return days > 0 ? now - days * DAY_MS : null
}

/** "%", "_" and "\" are literal in a search (LIKE ... ESCAPE '\'). */
export function likePattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
}

/** The part of an address people type: "https://www.example.com/a" -> "example.com/a". */
export function typedForm(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/^www\./i, '')
}
