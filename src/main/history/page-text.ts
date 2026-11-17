/**
 * Searching the text of visited pages (owner request 2026-11-17): rules that
 * need no database, unit tested. Pages are kept as plain text on this
 * computer only, tied to the history: deleting the visits (by hand, the fire
 * button, the retention days) deletes the text too.
 */

/** Text kept per page (characters): the start of an article is what people remember. */
export const MAX_PAGE_TEXT_LENGTH = 10_000
/** Words of a search used at most. */
const MAX_TERMS = 8
/** Characters shown around a match. */
const SNIPPET_RADIUS = 80

const FOLD: Readonly<Record<string, string>> = {
  İ: 'i',
  I: 'i',
  ı: 'i',
  ş: 's',
  Ş: 's',
  ç: 'c',
  Ç: 'c',
  ğ: 'g',
  Ğ: 'g',
  ö: 'o',
  Ö: 'o',
  ü: 'u',
  Ü: 'u',
  â: 'a',
  î: 'i',
  û: 'u'
}

/**
 * One form for searching, the same length as the text: Turkish letters as
 * typed on any keyboard ("bakım" and "bakim" match), lower case.
 */
export function fold(text: string): string {
  let out = ''
  for (const char of text) {
    const mapped = FOLD[char] ?? char.toLowerCase()
    // Keep positions: a letter whose lower case is longer stays as it is.
    out += mapped.length === char.length ? mapped : char
  }
  return out
}

/** The words of a search, folded, letters and digits only. */
export function searchTerms(query: string): string[] {
  return fold(query)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((term) => term.length >= 2)
    .slice(0, MAX_TERMS)
}

/** An FTS5 query for the words (each a prefix, all required); null for no words. */
export function ftsQuery(query: string): string | null {
  const terms = searchTerms(query)
  return terms.length === 0 ? null : terms.map((term) => `"${term}"*`).join(' AND ')
}

/** The text around the first matching word, from the page as written. */
export function snippetOf(body: string, query: string): string {
  const folded = fold(body)
  let at = -1
  for (const term of searchTerms(query)) {
    const found = folded.indexOf(term)
    if (found >= 0 && (at < 0 || found < at)) at = found
  }
  const clean = (text: string): string => text.replace(/\s+/g, ' ').trim()
  if (at < 0) return clean(body.slice(0, SNIPPET_RADIUS * 2))
  const start = Math.max(0, at - SNIPPET_RADIUS)
  const end = Math.min(body.length, at + SNIPPET_RADIUS)
  return `${start > 0 ? '…' : ''}${clean(body.slice(start, end))}${end < body.length ? '…' : ''}`
}

/** Page text from the page's answer (untrusted): a string, trimmed and cut. */
export function pageTextFrom(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const text = raw
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return text.length < 50 ? null : text.slice(0, MAX_PAGE_TEXT_LENGTH)
}

/** Isolated world of the text reader (cookie banners 1_000_007, passwords 1_000_006). */
export const PAGE_TEXT_WORLD_ID = 1_000_008

/**
 * The visible text of the page, or null for pages with a password box (login
 * and account pages are never kept).
 */
export const READ_PAGE_TEXT = `(() => {
  if (document.querySelector('input[type="password"]')) return null
  const body = document.body
  return body ? body.innerText.slice(0, ${String(MAX_PAGE_TEXT_LENGTH * 2)}) : null
})()`
