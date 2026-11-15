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

export const CAPTURE_ACTIONS = ['copy', 'save', 'pdf'] as const
/**
 * copy: to the clipboard; save: a PNG in Pictures\Teneke; pdf: into the PDF
 * basket (pictures collected for one PDF file).
 */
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
  /** pdf only: not added because the basket is full. */
  basketFull?: boolean
}

/**
 * The PDF basket. Pictures stay in the main process; the UI gets a small
 * preview of each and names them by id. Main alone writes the file, into
 * Documents\Teneke.
 */
export const PDF_LAYOUTS = ['a4', 'continuous'] as const
/** a4: A4 pages with a margin; continuous: one page per picture, as large as it is. */
export type PdfLayout = (typeof PDF_LAYOUTS)[number]

export interface PdfBasketItem {
  id: number
  /** Size of the picture in pixels. */
  width: number
  height: number
  /** data:image/jpeg;base64 preview (the top of the picture). */
  thumbnail: string
}

export interface PdfSaveResult {
  ok: boolean
  /** Name of the saved file, e.g. "Teneke 2026-11-15 10.05.07.pdf". */
  fileName: string | null
  /** Pages in the file. */
  pages: number
}

/** Upper bound for a position in the basket sent by the UI. */
export const MAX_PDF_BASKET_INDEX = 1000

/** Upper bound for a coordinate sent by the UI (DIP). */
export const MAX_CAPTURE_COORDINATE = 100_000

/**
 * Screen recording (video of the page area). The UI records (MediaRecorder
 * needs a renderer) and streams the WebM bytes to main; main alone opens,
 * names and finishes the file in Videos\Teneke. The UI can only get a video
 * of its own window, and only right after asking main (see ScreenRecorder).
 */
/** Why a recording stopped by itself: its time limit or the size limit. */
export type RecordingLimit = 'time' | 'size' | null

export interface RecordingResult {
  ok: boolean
  /** Name of the saved file, e.g. "Teneke 2026-11-14 10.05.07.webm". */
  fileName: string | null
  limit: RecordingLimit
}

/** A recording started; the UI stops it at limitMs (main enforces it too). */
export interface RecordingStarted {
  limitMs: number
}

/** Upper bound for one piece of video sent by the UI (bytes). */
export const MAX_RECORDING_CHUNK_BYTES = 16 * 1024 * 1024
/** A recording stops at this size (about 2 hours at the UI's bit rate). */
export const MAX_RECORDING_BYTES = 4 * 1024 * 1024 * 1024
/** Upper bound for the duration the UI reports (12 hours, ms). */
export const MAX_RECORDING_DURATION_MS = 12 * 60 * 60 * 1000
