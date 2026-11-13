/**
 * Raw image math for screenshots. Pure (no Electron), unit tested.
 * Pixels are 4 bytes each (Electron's NativeImage bitmap: BGRA), rows
 * top to bottom, no padding.
 */

export interface Bitmap {
  width: number
  height: number
  data: Buffer
}

export interface PixelRect {
  x: number
  y: number
  width: number
  height: number
}

const BYTES_PER_PIXEL = 4

/** A bitmap filled with one colour, given as BGRA bytes. */
export function solidBitmap(
  width: number,
  height: number,
  bgra: readonly [number, number, number, number]
): Bitmap {
  const data = Buffer.alloc(width * height * BYTES_PER_PIXEL)
  for (let i = 0; i < data.length; i += BYTES_PER_PIXEL) {
    data[i] = bgra[0]
    data[i + 1] = bgra[1]
    data[i + 2] = bgra[2]
    data[i + 3] = bgra[3]
  }
  return { width, height, data }
}

/** Intersection of `rect` with a `width` x `height` image; null when empty. */
export function clampRect(rect: PixelRect, width: number, height: number): PixelRect | null {
  const left = Math.max(0, Math.floor(rect.x))
  const top = Math.max(0, Math.floor(rect.y))
  const right = Math.min(width, Math.floor(rect.x + rect.width))
  const bottom = Math.min(height, Math.floor(rect.y + rect.height))
  if (right <= left || bottom <= top) return null
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/** Copies `source` into `target` at (x, y); whatever falls outside is cut off. */
export function drawBitmap(target: Bitmap, source: Bitmap, x: number, y: number): void {
  const area = clampRect(
    { x, y, width: source.width, height: source.height },
    target.width,
    target.height
  )
  if (!area) return
  const sourceLeft = area.x - Math.floor(x)
  const sourceTop = area.y - Math.floor(y)
  const rowBytes = area.width * BYTES_PER_PIXEL
  for (let row = 0; row < area.height; row++) {
    const from = ((sourceTop + row) * source.width + sourceLeft) * BYTES_PER_PIXEL
    const to = ((area.y + row) * target.width + area.x) * BYTES_PER_PIXEL
    source.data.copy(target.data, to, from, from + rowBytes)
  }
}

/** The part of `source` inside `rect` (clamped to the image); null when empty. */
export function cropBitmap(source: Bitmap, rect: PixelRect): Bitmap | null {
  const area = clampRect(rect, source.width, source.height)
  if (!area) return null
  if (area.width === source.width && area.height === source.height) return source
  const result: Bitmap = {
    width: area.width,
    height: area.height,
    data: Buffer.alloc(area.width * area.height * BYTES_PER_PIXEL)
  }
  drawBitmap(result, source, -area.x, -area.y)
  return result
}

/**
 * A rectangle in DIP (CSS pixels, what the UI measures) as image pixels at
 * `scale` (the display's scale factor, e.g. 1.25). Rounded outward so the
 * selection is never one pixel short.
 */
export function toPixelRect(rect: PixelRect, scale: number): PixelRect {
  const left = Math.floor(rect.x * scale)
  const top = Math.floor(rect.y * scale)
  const right = Math.ceil((rect.x + rect.width) * scale)
  const bottom = Math.ceil((rect.y + rect.height) * scale)
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/** A part of a composed screenshot: one pane's image at its place (pixels). */
export interface ComposePart {
  bitmap: Bitmap
  /** Place relative to the composed image's top-left corner. */
  x: number
  y: number
}

/**
 * One image from several panes (split view: two pages side by side). The
 * canvas is `width` x `height` pixels; gaps keep `background` (BGRA).
 */
export function composeBitmaps(
  width: number,
  height: number,
  parts: readonly ComposePart[],
  background: readonly [number, number, number, number]
): Bitmap {
  const canvas = solidBitmap(width, height, background)
  for (const part of parts) drawBitmap(canvas, part.bitmap, part.x, part.y)
  return canvas
}
