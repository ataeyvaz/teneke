/**
 * Remembers the main window's size, position and maximized state between
 * runs (owner report 2026-11-16: a maximized window came back at 1280x800).
 * Kept apart from session restore: it is not private data and applies even
 * when "restore the last session" is off. Full screen (F11 / HTML) is never
 * restored. The placement logic is pure and unit tested.
 */
import { z } from 'zod'
import type { Database } from '../storage/database'

export const DEFAULT_WINDOW_WIDTH = 1280
export const DEFAULT_WINDOW_HEIGHT = 800
export const MIN_WINDOW_WIDTH = 480
export const MIN_WINDOW_HEIGHT = 360
/** How much of the title bar must be on a screen for a saved position to be used. */
export const MIN_VISIBLE_WIDTH = 120
export const MIN_VISIBLE_HEIGHT = 40

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface SavedWindowState {
  /** The window's normal (not maximized) bounds. */
  bounds: Rect
  maximized: boolean
}

/** Where to open a window: bounds for the constructor, then maximize or not. */
export interface WindowPlacement {
  bounds: Partial<Rect> & { width: number; height: number }
  maximized: boolean
}

// Generous limits: a damaged row is cut down, never trusted.
const coordinate = z.number().int().min(-100_000).max(100_000)
const size = z.number().int().min(1).max(100_000)
const stateSchema = z.object({
  bounds: z.object({ x: coordinate, y: coordinate, width: size, height: size }),
  maximized: z.boolean()
})

export function readWindowState(raw: unknown): SavedWindowState | null {
  const parsed = stateSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

/** The area two rectangles share (0 when they do not touch). */
function overlap(a: Rect, b: Rect): { width: number; height: number } {
  return {
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
  }
}

/**
 * Where the window opens. The saved bounds are used as they are when the top
 * of the window (its title bar) is on one of the screens' work areas; a
 * window saved on a screen that is gone opens centred on the primary screen,
 * keeping its size if it fits. Sizes never go below the window's minimum or
 * above the work area.
 */
export function windowPlacement(
  saved: SavedWindowState | null,
  workAreas: readonly Rect[],
  primary: Rect
): WindowPlacement {
  if (!saved) {
    return {
      bounds: { width: DEFAULT_WINDOW_WIDTH, height: DEFAULT_WINDOW_HEIGHT },
      maximized: false
    }
  }
  const { bounds, maximized } = saved
  const titleBar: Rect = { ...bounds, height: Math.min(bounds.height, MIN_VISIBLE_HEIGHT) }
  const home = workAreas.find((area) => {
    const shared = overlap(titleBar, area)
    return (
      shared.width >= Math.min(MIN_VISIBLE_WIDTH, bounds.width) &&
      shared.height >= Math.min(MIN_VISIBLE_HEIGHT, bounds.height)
    )
  })
  const area = home ?? primary
  const width = clamp(bounds.width, MIN_WINDOW_WIDTH, Math.max(MIN_WINDOW_WIDTH, area.width))
  const height = clamp(bounds.height, MIN_WINDOW_HEIGHT, Math.max(MIN_WINDOW_HEIGHT, area.height))
  if (home) {
    // The title bar stays reachable: never above the work area's top.
    return { bounds: { x: bounds.x, y: Math.max(bounds.y, area.y), width, height }, maximized }
  }
  return {
    bounds: {
      x: area.x + Math.round((area.width - width) / 2),
      y: area.y + Math.round((area.height - height) / 2),
      width,
      height
    },
    maximized
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/** Table `window_state`, a single row. */
export class WindowStateStore {
  constructor(private readonly db: Database) {}

  load(): SavedWindowState | null {
    try {
      const row = this.db.prepare('SELECT data FROM window_state WHERE id = 1').get() as
        { data?: unknown } | undefined
      if (typeof row?.data !== 'string') return null
      return readWindowState(JSON.parse(row.data))
    } catch (error) {
      console.warn('[window] The saved window state could not be read:', error)
      return null
    }
  }

  save(state: SavedWindowState): void {
    const valid = readWindowState({
      bounds: {
        x: Math.round(state.bounds.x),
        y: Math.round(state.bounds.y),
        width: Math.round(state.bounds.width),
        height: Math.round(state.bounds.height)
      },
      maximized: state.maximized
    })
    if (!valid) {
      console.warn('[window] Not saving an invalid window state:', state)
      return
    }
    try {
      this.db
        .prepare(
          `INSERT INTO window_state (id, data) VALUES (1, ?)
           ON CONFLICT(id) DO UPDATE SET data = excluded.data`
        )
        .run(JSON.stringify(valid))
    } catch (error) {
      console.warn('[window] Saving the window state failed:', error)
    }
  }
}
