/**
 * Screenshot contract between the UI and the main process. Types only (the
 * sandboxed preload bundles it); validation lives in src/main/ipc (zod).
 *
 * Flow: the UI asks main to freeze the page area (main captures it, hides
 * the pages and hands back a picture of it), the user selects an area on
 * that picture, then the UI says what to do with which rectangle. The image
 * itself is cut, copied and saved by main; the UI never names a file.
 */

import type { Rect } from './ipc'

export const CAPTURE_ACTIONS = ['copy', 'save'] as const
/** copy: to the clipboard; save: a PNG in Pictures\Teneke. */
export type CaptureAction = (typeof CAPTURE_ACTIONS)[number]

/**
 * What to take:
 *  - area: a rectangle of the frozen picture, in DIP relative to its corner
 *  - all: the whole frozen picture (everything visible in the page area)
 *  - full-page: the whole page(s), including what is below the fold
 */
export type CaptureTarget = { kind: 'area'; rect: Rect } | { kind: 'all' } | { kind: 'full-page' }

/** The frozen page area, shown by the UI while the user selects. */
export interface CaptureFrame {
  /** data:image/png;base64 picture of the page area. */
  image: string
  /** Size of the page area in DIP (the picture is drawn at this size). */
  width: number
  height: number
}

export interface CaptureResult {
  ok: boolean
  /** Name of the saved file (save only), e.g. "Teneke 2026-11-13 14.32.05.png". */
  fileName: string | null
  /** A full-page picture was cut off at the height limit. */
  cutOff: boolean
}

/** Upper bound for a coordinate sent by the UI (DIP). */
export const MAX_CAPTURE_COORDINATE = 100_000
