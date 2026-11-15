/**
 * Find in page, zoom and print: shared constants and types. Types only (the
 * sandboxed preload bundles it); validation lives in src/main/ipc (zod).
 */

/** Height (px) of the find bar right above the page (Tailwind h-10). */
export const FIND_BAR_HEIGHT = 40
/** Longest text searched for in a page. */
export const MAX_FIND_TEXT_LENGTH = 500

/** What the find bar shows: "3/12". */
export interface FindResult {
  /** 1-based position of the highlighted match; 0 when there is none. */
  active: number
  matches: number
}

export const ZOOM_ACTIONS = ['in', 'out', 'reset'] as const
export type ZoomAction = (typeof ZOOM_ACTIONS)[number]

/** Zoom levels in percent, like Chrome's. */
export const ZOOM_STEPS = [
  25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500
] as const

/** The next zoom level from `percent` in a direction; the same at the ends. */
export function nextZoom(percent: number, action: ZoomAction): number {
  if (action === 'reset') return 100
  if (action === 'in') return ZOOM_STEPS.find((step) => step > percent + 0.5) ?? percent
  return [...ZOOM_STEPS].reverse().find((step) => step < percent - 0.5) ?? percent
}
