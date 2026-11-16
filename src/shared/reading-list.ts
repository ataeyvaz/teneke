/**
 * Reading list contract between the UI and the main process. Types only.
 * The page added is the active tab's (read by main); entries are named by id.
 */

export interface ReadingEntry {
  id: number
  url: string
  title: string
  /** When it was added, ms since epoch. */
  addedAt: number
  /** Opened from the list or marked as read. */
  read: boolean
}

/** At most this many pages on the list. */
export const MAX_READING_ENTRIES = 2000
