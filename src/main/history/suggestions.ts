import type { Session } from 'electron'
import { z } from 'zod'
import type { Suggestion } from '@shared/history'
import type { SearchEngineId } from '@shared/settings'
import type { HistoryMatch } from './HistoryStore'
import type { BookmarkEntry } from '@shared/bookmarks'

/**
 * Suggestions under the address bar while typing: visits from the history
 * (local) and, when the setting allows, the search engine's own suggestions
 * (what is typed is sent to the engine — owner decision 2026-11-15).
 */

/** At most this many bookmarks, visits and searches are suggested. */
export const MAX_BOOKMARK_SUGGESTIONS = 3
export const MAX_HISTORY_SUGGESTIONS = 5
export const MAX_SEARCH_SUGGESTIONS = 4
/** Longer text is not sent anywhere (and long text rarely has suggestions). */
export const MAX_SUGGEST_INPUT = 200
const TIMEOUT_MS = 2_000

/**
 * The engines' suggestion addresses (no key needed; checked live on
 * 2026-11-15). Bing's and Startpage's public endpoints answered with nothing
 * that day, so those engines get history suggestions only.
 */
export function suggestUrl(engine: SearchEngineId, text: string): string | null {
  const q = encodeURIComponent(text)
  switch (engine) {
    case 'duckduckgo':
      return `https://duckduckgo.com/ac/?q=${q}&type=list&kl=tr-tr`
    case 'google':
      return `https://suggestqueries.google.com/complete/search?client=firefox&hl=tr&q=${q}`
    case 'brave':
      return `https://search.brave.com/api/suggest?q=${q}`
    case 'bing':
    case 'startpage':
      return null
  }
}

/** Engines that have suggestions (the settings panel says which do not). */
export function engineHasSuggestions(engine: SearchEngineId): boolean {
  return suggestUrl(engine, 'x') !== null
}

/** The OpenSearch answer: ["typed", ["suggestion", ...], ...]. */
const answerSchema = z.tuple([z.string(), z.array(z.unknown()).max(50)]).rest(z.unknown())

/** The suggestions in an engine's answer, cleaned; [] when it is not one. */
export function parseSuggestions(raw: unknown): string[] {
  const parsed = answerSchema.safeParse(raw)
  if (!parsed.success) return []
  const result: string[] = []
  for (const item of parsed.data[1]) {
    if (typeof item !== 'string') continue
    const text = item
      .replace(/\p{Cc}/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (text !== '' && text.length <= MAX_SUGGEST_INPUT && !result.includes(text)) result.push(text)
  }
  return result
}

/**
 * Whether typed text may be sent to the engine: not empty, not too long,
 * and not a full address with a scheme (a pasted link may carry private
 * tokens; Teneke does not send it).
 */
export function maySendToEngine(text: string): boolean {
  const typed = text.trim()
  return typed !== '' && typed.length <= MAX_SUGGEST_INPUT && !/^[a-z][a-z0-9+.-]*:/i.test(typed)
}

/** Asks the engine (no cookies, short timeout); [] on any failure. */
export async function fetchSuggestions(
  session: Session,
  engine: SearchEngineId,
  text: string
): Promise<string[]> {
  if (!maySendToEngine(text)) return []
  const url = suggestUrl(engine, text.trim())
  if (url === null) return []
  try {
    const response = await session.fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      credentials: 'omit'
    })
    if (!response.ok) return []
    return parseSuggestions(JSON.parse(await response.text()))
  } catch (error) {
    // Typing fast cancels nothing here, but offline is normal: log quietly.
    console.info('[suggest] Search suggestions unavailable:', String(error))
    return []
  }
}

/**
 * The list shown: bookmarks first, then visits of other addresses, then
 * searches the user did not type exactly.
 */
export function combineSuggestions(
  typed: string,
  bookmarks: readonly BookmarkEntry[],
  visits: readonly HistoryMatch[],
  searches: readonly string[]
): Suggestion[] {
  const text = typed.trim().toLocaleLowerCase('tr')
  const marked = bookmarks.slice(0, MAX_BOOKMARK_SUGGESTIONS)
  const markedUrls = new Set(marked.map((bookmark) => bookmark.url))
  const list: Suggestion[] = [
    ...marked.map(({ id, url, title }): Suggestion => ({ kind: 'bookmark', id, url, title })),
    ...visits
      .filter((visit) => !markedUrls.has(visit.url))
      .slice(0, MAX_HISTORY_SUGGESTIONS)
      .map(({ id, url, title }): Suggestion => ({ kind: 'history', id, url, title }))
  ]
  for (const search of searches) {
    if (search.toLocaleLowerCase('tr') === text) continue
    if (list.filter((item) => item.kind === 'search').length >= MAX_SEARCH_SUGGESTIONS) break
    list.push({ kind: 'search', text: search })
  }
  return list
}
