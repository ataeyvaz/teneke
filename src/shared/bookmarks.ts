/**
 * Bookmarks contract between the UI and the main process. Types only (the
 * sandboxed preload bundles it). The UI names bookmarks by id; which page is
 * bookmarked (Ctrl+D, the star) is the active tab's, read by main.
 */

export interface BookmarkEntry {
  id: number
  url: string
  title: string
}

/** Where the bookmark bar shows (owner decision 2026-11-15: on new tabs only). */
export const BOOKMARK_BAR_MODES = ['new-tab', 'always', 'never'] as const
export type BookmarkBarMode = (typeof BOOKMARK_BAR_MODES)[number]

/** Height (px) of the bookmark bar (Tailwind h-8). */
export const BOOKMARK_BAR_HEIGHT = 32
/** Longest bookmark name. */
export const MAX_BOOKMARK_TITLE_LENGTH = 200
/** At most this many bookmarks. */
export const MAX_BOOKMARKS = 5000
