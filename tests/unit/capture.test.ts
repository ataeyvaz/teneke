import { describe, expect, it } from 'vitest'
import {
  clampRect,
  composeBitmaps,
  cropBitmap,
  solidBitmap,
  toPixelRect,
  type Bitmap
} from '../../src/main/capture/bitmap'
import { captureFileName } from '../../src/main/capture/capture-files'
import { captureFinishArgs } from '../../src/main/ipc/schemas'
import { MAX_CAPTURE_COORDINATE } from '../../src/shared/capture'
import {
  captureNotice,
  normalizeSelection,
  selectionLabel
} from '../../src/renderer/src/lib/capture'

/** First byte (blue channel) of the pixel at (x, y): used as a marker. */
function marker(bitmap: Bitmap, x: number, y: number): number {
  return bitmap.data[(y * bitmap.width + x) * 4] ?? -1
}

const RED = [0, 0, 255, 255] as const
const GAP = [7, 7, 7, 255] as const

describe('bitmap math', () => {
  it('clamps a rectangle to the image and rejects empty ones', () => {
    expect(clampRect({ x: -5, y: 2, width: 20, height: 3 }, 10, 10)).toEqual({
      x: 0,
      y: 2,
      width: 10,
      height: 3
    })
    expect(clampRect({ x: 12, y: 0, width: 5, height: 5 }, 10, 10)).toBeNull()
    expect(clampRect({ x: 1, y: 1, width: 0, height: 5 }, 10, 10)).toBeNull()
  })

  it('crops exactly the selected pixels', () => {
    const source = solidBitmap(4, 3, [0, 0, 0, 255])
    source.data[(1 * 4 + 2) * 4] = 99 // pixel (2, 1)
    const cropped = cropBitmap(source, { x: 2, y: 1, width: 2, height: 2 })
    expect(cropped).not.toBeNull()
    expect(cropped?.width).toBe(2)
    expect(cropped?.height).toBe(2)
    expect(cropped && marker(cropped, 0, 0)).toBe(99)
    expect(cropped?.data.length).toBe(2 * 2 * 4)
  })

  it('crops to nothing outside the image', () => {
    expect(cropBitmap(solidBitmap(2, 2, RED), { x: 5, y: 5, width: 3, height: 3 })).toBeNull()
  })

  it('turns a DIP selection into image pixels, rounding outward', () => {
    expect(toPixelRect({ x: 10, y: 10, width: 101, height: 51 }, 1.25)).toEqual({
      x: 12,
      y: 12,
      width: 127,
      height: 65
    })
    expect(toPixelRect({ x: 3, y: 4, width: 5, height: 6 }, 1)).toEqual({
      x: 3,
      y: 4,
      width: 5,
      height: 6
    })
  })

  it('composes split panes side by side, gaps keep the background', () => {
    const left = solidBitmap(3, 2, [1, 0, 0, 255])
    const right = solidBitmap(3, 2, [2, 0, 0, 255])
    const canvas = composeBitmaps(
      8,
      2,
      [
        { bitmap: left, x: 0, y: 0 },
        { bitmap: right, x: 5, y: 0 }
      ],
      GAP
    )
    expect(canvas.width).toBe(8)
    expect([0, 2, 3, 4, 5, 7].map((x) => marker(canvas, x, 1))).toEqual([1, 1, 7, 7, 2, 2])
  })

  it('cuts off a part that does not fit', () => {
    const canvas = composeBitmaps(4, 4, [{ bitmap: solidBitmap(10, 10, RED), x: 2, y: 2 }], GAP)
    expect(marker(canvas, 1, 1)).toBe(7)
    expect(marker(canvas, 3, 3)).toBe(0) // red's blue channel
    expect(canvas.data.length).toBe(4 * 4 * 4)
  })
})

describe('capture file names', () => {
  it('uses the local date and time without characters Windows forbids', () => {
    const name = captureFileName(new Date(2026, 10, 3, 9, 5, 7), 'png')
    expect(name).toBe('Teneke 2026-11-03 09.05.07.png')
    expect(name).not.toMatch(/[<>:"/\\|?*]/)
    expect(captureFileName(new Date(2026, 0, 1, 0, 0, 0), 'webm')).toBe(
      'Teneke 2026-01-01 00.00.00.webm'
    )
  })
})

describe('capture IPC arguments', () => {
  it('accepts copy/save of an area, everything or the full page', () => {
    for (const args of [
      ['copy', { kind: 'all' }],
      ['save', { kind: 'full-page' }],
      ['save', { kind: 'area', rect: { x: 0, y: 0, width: 10, height: 5.5 } }]
    ]) {
      expect(captureFinishArgs.safeParse(args).success).toBe(true)
    }
  })

  it.each([
    [['delete', { kind: 'all' }]],
    [['save']],
    [['save', { kind: 'all' }, 'extra']],
    [['save', { kind: 'file', path: 'C:\\x.png' }]],
    [['save', { kind: 'all', path: 'C:\\x.png' }]],
    [['save', { kind: 'area', rect: { x: -1, y: 0, width: 5, height: 5 } }]],
    [['save', { kind: 'area', rect: { x: 0, y: 0, width: 0, height: 5 } }]],
    [['save', { kind: 'area', rect: { x: 0, y: 0, width: Infinity, height: 5 } }]],
    [['save', { kind: 'area', rect: { x: Number.NaN, y: 0, width: 5, height: 5 } }]],
    [
      ['save', { kind: 'area', rect: { x: 0, y: 0, width: MAX_CAPTURE_COORDINATE + 1, height: 5 } }]
    ],
    [['save', { kind: 'area', rect: { x: 0, y: 0, width: 5, height: 5, path: 'x' } }]]
  ])('rejects %j', (args) => {
    expect(captureFinishArgs.safeParse(args).success).toBe(false)
  })
})

describe('capture UI helpers', () => {
  it('normalizes a drag in any direction', () => {
    expect(normalizeSelection({ x: 50, y: 40 }, { x: 10, y: 60 })).toEqual({
      x: 10,
      y: 40,
      width: 40,
      height: 20
    })
    expect(selectionLabel({ x: 0, y: 0, width: 640, height: 480 })).toBe('640 × 480')
  })

  it('tells the user what happened', () => {
    expect(captureNotice({ ok: true, fileName: null, cutOff: false }, 'copy')).toBe(
      'Panoya kopyalandı'
    )
    expect(captureNotice({ ok: true, fileName: 'a.png', cutOff: true }, 'save')).toBe(
      'Kaydedildi: Resimler\\Teneke\\a.png (sayfa çok uzun, sonu kesildi)'
    )
    expect(captureNotice({ ok: false, fileName: null, cutOff: false }, 'save')).toBe(
      'Görüntü kaydedilemedi'
    )
  })
})
