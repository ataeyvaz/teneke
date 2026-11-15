/**
 * How screenshots are laid out on PDF pages. Pure, unit tested.
 *
 *  - "a4": A4 pages with a margin of about 1 cm. A picture taller than a page
 *    continues on the next ones; it is cut at a blank row near the end of the
 *    page when there is one, so a line of text is not cut in half.
 *  - "continuous": one page per picture, exactly as large as the picture.
 */
import type { Bitmap } from './bitmap'
import { MAX_PDF_PAGE_PT } from './pdf-writer'

/** A4 in points (210 x 297 mm). */
export const A4_WIDTH_PT = 595.28
export const A4_HEIGHT_PT = 841.89
/** 1 cm (owner decision 2026-11-14). */
export const A4_MARGIN_PT = 28.35
/** A screen pixel at 96 dpi is 0.75 pt; pictures are never drawn larger. */
export const PT_PER_PX = 0.75
/** How far back from the end of a page a blank row is looked for (part of the page). */
export const CUT_SEARCH_PART = 0.15
/** Channel difference still counted as "the same colour" in a blank row. */
const BLANK_TOLERANCE = 6

/** One page: which rows of the picture it shows, and where (points). */
export interface PagePlan {
  pageWidth: number
  pageHeight: number
  /** Rows of the picture on this page (pixels). */
  top: number
  rows: number
  /** Bottom-left corner and size of the picture part on the page. */
  x: number
  y: number
  drawWidth: number
  drawHeight: number
}

/** One page of exactly the picture's size (shrunk only if a reader could not open it). */
export function planContinuous(width: number, height: number): PagePlan[] {
  if (width <= 0 || height <= 0) return []
  const scale = Math.min(PT_PER_PX, MAX_PDF_PAGE_PT / width, MAX_PDF_PAGE_PT / height)
  const drawWidth = width * scale
  const drawHeight = height * scale
  return [
    {
      pageWidth: drawWidth,
      pageHeight: drawHeight,
      top: 0,
      rows: height,
      x: 0,
      y: 0,
      drawWidth,
      drawHeight
    }
  ]
}

/**
 * A4 pages for a picture of `width` x `height` pixels. `findCut(from, to)`
 * returns a row in [from, to] where the picture may be cut (a blank row), or
 * null; the nearest one to `to` is best.
 */
export function planA4(
  width: number,
  height: number,
  findCut: (from: number, to: number) => number | null
): PagePlan[] {
  if (width <= 0 || height <= 0) return []
  const contentWidth = A4_WIDTH_PT - 2 * A4_MARGIN_PT
  const contentHeight = A4_HEIGHT_PT - 2 * A4_MARGIN_PT
  // Fit the width; small pictures keep their natural size.
  const scale = Math.min(PT_PER_PX, contentWidth / width)
  const rowsPerPage = Math.max(1, Math.floor(contentHeight / scale))
  const drawWidth = width * scale
  const x = (A4_WIDTH_PT - drawWidth) / 2

  const plans: PagePlan[] = []
  let top = 0
  while (top < height) {
    let rows = height - top
    if (rows > rowsPerPage) {
      const end = top + rowsPerPage
      const from = end - Math.floor(rowsPerPage * CUT_SEARCH_PART)
      const cut = findCut(from, end)
      rows = cut !== null && cut > top && cut <= end ? cut - top : rowsPerPage
    }
    const drawHeight = rows * scale
    plans.push({
      pageWidth: A4_WIDTH_PT,
      pageHeight: A4_HEIGHT_PT,
      top,
      rows,
      x,
      // From the top margin downward (PDF's y grows upward).
      y: A4_HEIGHT_PT - A4_MARGIN_PT - drawHeight,
      drawWidth,
      drawHeight
    })
    top += rows
  }
  return plans
}

/** Every pixel of the row has (almost) the colour of the row's first pixel. */
function isBlankRow(bitmap: Bitmap, row: number): boolean {
  const start = row * bitmap.width * 4
  const data = bitmap.data
  const b = data[start] ?? 0
  const g = data[start + 1] ?? 0
  const r = data[start + 2] ?? 0
  for (let offset = start + 4; offset < start + bitmap.width * 4; offset += 4) {
    if (
      Math.abs((data[offset] ?? 0) - b) > BLANK_TOLERANCE ||
      Math.abs((data[offset + 1] ?? 0) - g) > BLANK_TOLERANCE ||
      Math.abs((data[offset + 2] ?? 0) - r) > BLANK_TOLERANCE
    ) {
      return false
    }
  }
  return true
}

/**
 * The blank row nearest to `to`, looking back as far as `from`: the picture
 * is cut ABOVE the returned row. null when every row there has content.
 */
export function findBlankRow(bitmap: Bitmap, from: number, to: number): number | null {
  const last = Math.min(Math.floor(to), bitmap.height - 1)
  const first = Math.max(1, Math.floor(from))
  for (let row = last; row >= first; row--) {
    if (isBlankRow(bitmap, row)) return row
  }
  return null
}
