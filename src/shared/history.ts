/**
 * History contract between the UI and the main process. Types only (the
 * sandboxed preload bundles it); validation lives in src/main/ipc (zod).
 * The UI names visits by id: which address is opened is looked up in main.
 */

/** One visit, newest first in every list. */
export interface HistoryEntry {
  id: number
  url: string
  title: string
  /** Milliseconds since 1970. */
  visitedAt: number
}

/** A visited page whose text matches a search (newest visit's id opens it). */
export interface HistoryTextMatch {
  id: number
  url: string
  title: string
  /** The words around the match, from the page as written. */
  snippet: string
  visitedAt: number
}

/** Where a page of the list starts: right after this visit. */
export interface HistoryCursor {
  visitedAt: number
  id: number
}

export interface HistoryPage {
  entries: HistoryEntry[]
  /** There are older visits after these. */
  more: boolean
  /** Where the next page starts (pass back to get it). */
  next: HistoryCursor | null
}

/** Days visits are kept (0 = until the user deletes them). Owner decision 2026-11-15: 90. */
export const HISTORY_DAYS = [30, 90, 365, 0] as const
export type HistoryDays = (typeof HISTORY_DAYS)[number]

/** Where a history entry or a suggestion is opened. */
export const OPEN_DISPOSITIONS = ['current', 'new-tab'] as const
export type OpenDisposition = (typeof OPEN_DISPOSITIONS)[number]

/** Upper bound for the history search text. */
export const MAX_HISTORY_QUERY_LENGTH = 200
/** Visits per page of the history list. */
export const HISTORY_PAGE_SIZE = 100

/**
 * One line under the address bar while typing. Visits and bookmarks are
 * named by id (opened by main); a search is just text, searched like typed.
 */
export type Suggestion =
  | { kind: 'history'; id: number; url: string; title: string }
  | { kind: 'bookmark'; id: number; url: string; title: string }
  | { kind: 'search'; text: string }
