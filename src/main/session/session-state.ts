/**
 * What "restore the last session" keeps: per window its tabs (each with its
 * back/forward list), which tab was active and the split view. Pure, unit
 * tested. Only addresses and titles are kept — never what was typed into
 * pages (form contents stay private).
 */
import { z } from 'zod'
import {
  isRecordable,
  MAX_HISTORY_TITLE_LENGTH,
  MAX_HISTORY_URL_LENGTH
} from '../history/history-policy'

export const SESSION_VERSION = 1
/** Upper bounds for a saved session (a damaged or huge file is cut down, never trusted). */
export const MAX_SAVED_WINDOWS = 20
export const MAX_SAVED_TABS = 500
export const MAX_SAVED_ENTRIES = 50

export interface SavedEntry {
  url: string
  title: string
}

/** A tab: its back/forward list, or the start page. */
export type SavedTab =
  | { startPage: true; hidden?: true }
  | { startPage: false; entries: SavedEntry[]; index: number; hidden?: true }

export interface SavedWindow {
  tabs: SavedTab[]
  /** Position of the active tab in `tabs`. */
  activeIndex: number
  /** Split view: positions of the left and right tab. */
  split: [number, number] | null
}

export interface SavedSession {
  version: typeof SESSION_VERSION
  windows: SavedWindow[]
}

/**
 * A tab's back/forward list as kept: websites only (the start page, error
 * pages and internal pages are dropped), at most MAX_SAVED_ENTRIES around
 * the current one. null when nothing is left to restore.
 */
export function savableHistory(
  entries: readonly SavedEntry[],
  index: number
): { entries: SavedEntry[]; index: number } | null {
  const kept: SavedEntry[] = []
  let current = -1
  entries.forEach((entry, position) => {
    if (!isRecordable(entry.url)) return
    if (position <= index) current = kept.length
    kept.push({ url: entry.url, title: entry.title.slice(0, MAX_HISTORY_TITLE_LENGTH) })
  })
  if (kept.length === 0) return null
  const at = Math.max(0, current)
  // Keep the current entry and as much as fits around it, older ones first.
  const start = Math.max(
    0,
    Math.min(at - Math.floor(MAX_SAVED_ENTRIES / 2), kept.length - MAX_SAVED_ENTRIES)
  )
  const window = kept.slice(start, start + MAX_SAVED_ENTRIES)
  return { entries: window, index: at - start }
}

const entrySchema = z.object({
  url: z.string().max(MAX_HISTORY_URL_LENGTH),
  title: z.string().max(MAX_HISTORY_TITLE_LENGTH)
})
const tabSchema = z.union([
  z.object({ startPage: z.literal(true), hidden: z.literal(true).optional() }),
  z.object({
    startPage: z.literal(false),
    entries: z.array(entrySchema).max(MAX_SAVED_ENTRIES * 4),
    index: z.number().int().min(0),
    hidden: z.literal(true).optional()
  })
])
const windowSchema = z.object({
  tabs: z.array(tabSchema).max(MAX_SAVED_TABS * 2),
  activeIndex: z.number().int().min(0),
  split: z.tuple([z.number().int().min(0), z.number().int().min(0)]).nullable()
})
const sessionSchema = z.object({
  version: z.literal(SESSION_VERSION),
  windows: z.array(windowSchema).max(MAX_SAVED_WINDOWS * 2)
})

/**
 * A saved session read back: validated, cut to the limits, and every address
 * checked again (the file may be damaged or come from an older version).
 * null when there is nothing to restore.
 */
export function readSavedSession(raw: unknown): SavedSession | null {
  const parsed = sessionSchema.safeParse(raw)
  if (!parsed.success) return null
  const windows: SavedWindow[] = []
  for (const saved of parsed.data.windows.slice(0, MAX_SAVED_WINDOWS)) {
    const tabs: SavedTab[] = []
    // Old positions -> new positions (tabs that are dropped shift the rest).
    const moved = new Map<number, number>()
    saved.tabs.slice(0, MAX_SAVED_TABS).forEach((tab, position) => {
      const hidden = tab.hidden === true ? { hidden: true as const } : {}
      if (tab.startPage) {
        moved.set(position, tabs.length)
        tabs.push({ startPage: true, ...hidden })
        return
      }
      const history = savableHistory(tab.entries, tab.index)
      if (!history) return
      moved.set(position, tabs.length)
      tabs.push({ startPage: false, ...history, ...hidden })
    })
    if (tabs.length === 0) continue
    const left = saved.split ? moved.get(saved.split[0]) : undefined
    const right = saved.split ? moved.get(saved.split[1]) : undefined
    windows.push({
      tabs,
      activeIndex: Math.min(moved.get(saved.activeIndex) ?? 0, tabs.length - 1),
      split: left !== undefined && right !== undefined && left !== right ? [left, right] : null
    })
  }
  return windows.length > 0 ? { version: SESSION_VERSION, windows } : null
}
