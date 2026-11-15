import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { solidBitmap, type Bitmap } from '../../src/main/capture/bitmap'
import { captureFileName } from '../../src/main/capture/capture-files'
import {
  A4_HEIGHT_PT,
  A4_MARGIN_PT,
  A4_WIDTH_PT,
  findBlankRow,
  planA4,
  planContinuous,
  PT_PER_PX
} from '../../src/main/capture/pdf-layout'
import {
  MAX_BASKET_BYTES,
  MAX_BASKET_ITEMS,
  PdfBasket,
  type PdfImageTools
} from '../../src/main/capture/PdfBasket'
import { MAX_PDF_PAGE_PT, writePdf, type PdfPage } from '../../src/main/capture/pdf-writer'
import {
  captureFinishArgs,
  pdfItemArgs,
  pdfMoveArgs,
  pdfSaveArgs
} from '../../src/main/ipc/schemas'
import { parseSetting } from '../../src/main/settings/settings-schema'
import { captureNotice, PDF_LAYOUT_CHOICES, pdfNotice } from '../../src/renderer/src/lib/capture'
import { DEFAULT_SETTINGS } from '../../src/shared/settings'

const WHITE = [255, 255, 255, 255] as const
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9])

const page = (changes: Partial<PdfPage> = {}): PdfPage => ({
  width: 595.28,
  height: 841.89,
  picture: { jpeg: JPEG, width: 800, height: 600 },
  x: 28.35,
  y: 400,
  drawWidth: 538.58,
  drawHeight: 403.94,
  ...changes
})

/** Byte offsets of every object, read back from the cross-reference table. */
function xrefOffsets(pdf: Buffer): number[] {
  const text = pdf.toString('latin1')
  const start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)?.[1])
  expect(text.slice(start, start + 5)).toBe('xref\n')
  const lines = text.slice(start).split('\n')
  const count = Number(/^0 (\d+)$/.exec(lines[1] ?? '')?.[1])
  return lines.slice(2, 2 + count).map((line) => Number(line.slice(0, 10)))
}

describe('writePdf', () => {
  const created = new Date(Date.UTC(2026, 10, 15, 9, 5, 7))

  it('writes a file readers can find their way in', () => {
    const pdf = writePdf(
      [page(), page({ picture: { jpeg: JPEG, width: 10, height: 20 } })],
      created
    )
    const text = pdf.toString('latin1')
    expect(text.startsWith('%PDF-1.4\n')).toBe(true)
    expect(text.endsWith('%%EOF\n')).toBe(true)
    expect(text).toContain('/Type /Pages /Count 2 /Kids [4 0 R 7 0 R]')
    expect(text).toContain('/CreationDate (D:20261115090507Z)')

    // Every entry of the cross-reference table points at its object.
    const offsets = xrefOffsets(pdf)
    expect(offsets).toHaveLength(10)
    for (let id = 1; id < offsets.length; id++) {
      const at = offsets[id] ?? -1
      expect(text.slice(at, at + `${String(id)} 0 obj`.length)).toBe(`${String(id)} 0 obj`)
    }
  })

  it('places each picture on its page and stores the JPEG untouched', () => {
    const jpeg = Buffer.from([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9])
    const pdf = writePdf([page({ picture: { jpeg, width: 800, height: 600 } })], created)
    const text = pdf.toString('latin1')
    expect(text).toContain('/MediaBox [0 0 595.28 841.89]')
    expect(text).toContain('q 538.58 0 0 403.94 28.35 400 cm /Im0 Do Q')
    expect(text).toContain(
      '/Width 800 /Height 600 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length 7'
    )
    expect(pdf.includes(jpeg)).toBe(true)
  })

  it('refuses what cannot be a page', () => {
    expect(() => writePdf([], created)).toThrow()
    expect(() => writePdf([page({ width: 0 })], created)).toThrow()
    expect(() => writePdf([page({ drawHeight: Number.NaN })], created)).toThrow()
    expect(() => writePdf([page({ height: MAX_PDF_PAGE_PT + 1 })], created)).toThrow()
    expect(() =>
      writePdf([page({ picture: { jpeg: Buffer.alloc(0), width: 1, height: 1 } })], created)
    ).toThrow()
  })
})

describe('planContinuous', () => {
  it('makes one page exactly as large as the picture (96 dpi)', () => {
    expect(planContinuous(800, 2000)).toEqual([
      {
        pageWidth: 600,
        pageHeight: 1500,
        top: 0,
        rows: 2000,
        x: 0,
        y: 0,
        drawWidth: 600,
        drawHeight: 1500
      }
    ])
  })

  it('shrinks a picture no reader could open at full size', () => {
    const [plan] = planContinuous(2000, 40_000)
    expect(plan?.pageHeight).toBeCloseTo(MAX_PDF_PAGE_PT)
    expect(plan?.pageWidth).toBeCloseTo((2000 * MAX_PDF_PAGE_PT) / 40_000)
    expect(plan?.rows).toBe(40_000)
  })

  it('has nothing for an empty picture', () => {
    expect(planContinuous(0, 10)).toEqual([])
  })
})

describe('planA4', () => {
  const never = (): null => null
  const contentWidth = A4_WIDTH_PT - 2 * A4_MARGIN_PT
  const contentHeight = A4_HEIGHT_PT - 2 * A4_MARGIN_PT

  it('a small picture keeps its natural size, centred, under the top margin', () => {
    const [plan, ...rest] = planA4(400, 300, never)
    expect(rest).toEqual([])
    expect(plan).toMatchObject({
      pageWidth: A4_WIDTH_PT,
      pageHeight: A4_HEIGHT_PT,
      top: 0,
      rows: 300
    })
    expect(plan?.drawWidth).toBeCloseTo(400 * PT_PER_PX)
    expect(plan?.x).toBeCloseTo((A4_WIDTH_PT - 300) / 2)
    expect((plan?.y ?? 0) + (plan?.drawHeight ?? 0)).toBeCloseTo(A4_HEIGHT_PT - A4_MARGIN_PT)
  })

  it('a wide picture is fitted between the margins', () => {
    const [plan] = planA4(1280, 500, never)
    expect(plan?.drawWidth).toBeCloseTo(contentWidth)
    expect(plan?.x).toBeCloseTo(A4_MARGIN_PT)
  })

  it('a long picture continues on the next pages: every row once, nothing past the margins', () => {
    const height = 9000
    const plans = planA4(1280, height, never)
    expect(plans.length).toBeGreaterThan(1)
    let next = 0
    for (const plan of plans) {
      expect(plan.top).toBe(next)
      expect(plan.drawHeight).toBeLessThanOrEqual(contentHeight + 0.01)
      expect(plan.y).toBeGreaterThanOrEqual(A4_MARGIN_PT - 0.01)
      next += plan.rows
    }
    expect(next).toBe(height)
  })

  it('cuts at the blank row it is offered instead of the very end of the page', () => {
    const asked: [number, number][] = []
    const plans = planA4(1280, 9000, (from, to) => {
      asked.push([from, to])
      return to - 40
    })
    const full = planA4(1280, 9000, never)[0]?.rows ?? 0
    expect(plans[0]?.rows).toBe(full - 40)
    // Looked for only near the end of the page.
    expect(asked[0]?.[1]).toBe(full)
    expect(asked[0]?.[0]).toBeGreaterThan(full * 0.8)
    expect(plans.reduce((sum, plan) => sum + plan.rows, 0)).toBe(9000)
  })

  it('ignores a cut that would not move forward', () => {
    const plans = planA4(1280, 5000, () => 0)
    expect(plans.reduce((sum, plan) => sum + plan.rows, 0)).toBe(5000)
    expect(plans.every((plan) => plan.rows > 0)).toBe(true)
  })
})

describe('findBlankRow', () => {
  /** White picture with "text" (a dark pixel) on the given rows. */
  function withText(height: number, rows: number[]): Bitmap {
    const bitmap = solidBitmap(8, height, WHITE)
    for (const row of rows) bitmap.data.writeUInt32LE(0xff000000, (row * 8 + 3) * 4)
    return bitmap
  }

  it('finds the blank row nearest to the end of the page', () => {
    const bitmap = withText(20, [15, 16, 17, 18, 19])
    expect(findBlankRow(bitmap, 5, 19)).toBe(14)
  })

  it('reports when every row there has content', () => {
    const bitmap = withText(20, [10, 11, 12, 13, 14, 15])
    expect(findBlankRow(bitmap, 10, 15)).toBeNull()
  })

  it('counts an evenly coloured row as blank, whatever the colour', () => {
    const bitmap = solidBitmap(8, 10, [20, 30, 40, 255])
    expect(findBlankRow(bitmap, 2, 8)).toBe(8)
  })

  it('never reads outside the picture', () => {
    const bitmap = withText(10, [])
    expect(findBlankRow(bitmap, -5, 500)).toBe(9)
  })
})

describe('PdfBasket', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  /** Pictures are "PNG" buffers whose first two bytes are width and height / 100. */
  const tools: PdfImageTools = {
    decode: (png) => (png[0] === 0 ? null : solidBitmap(png[0] ?? 1, (png[1] ?? 1) * 100, WHITE)),
    jpeg: (bitmap) => Buffer.from(`jpeg ${String(bitmap.width)}x${String(bitmap.height)}`)
  }
  const picture = (width: number, hundreds: number): Buffer => Buffer.from([width, hundreds, 9])

  function setup(): {
    basket: PdfBasket
    documents: string
    changes: ReturnType<typeof vi.fn>
    saved: ReturnType<typeof vi.fn>
  } {
    const documents = mkdtempSync(join(tmpdir(), 'teneke-pdf-'))
    dirs.push(documents)
    const changes = vi.fn()
    const saved = vi.fn()
    const basket = new PdfBasket({
      tools,
      documentsDir: () => documents,
      onChange: changes,
      onSaved: saved,
      now: () => new Date(2026, 10, 15, 10, 5, 7)
    })
    return { basket, documents, changes, saved }
  }

  it('collects pictures in order and shows only previews of them', () => {
    const { basket, changes } = setup()
    expect(basket.add(picture(50, 3), 50, 300, 'thumb-a')).toBe(true)
    expect(basket.add(picture(60, 4), 60, 400, 'thumb-b')).toBe(true)
    expect(basket.list()).toEqual([
      { id: 1, width: 50, height: 300, thumbnail: 'thumb-a' },
      { id: 2, width: 60, height: 400, thumbnail: 'thumb-b' }
    ])
    expect(changes).toHaveBeenCalledTimes(2)
  })

  it('moves, removes and clears by id; unknown ids change nothing', () => {
    const { basket } = setup()
    for (const name of ['a', 'b', 'c']) basket.add(picture(50, 1), 50, 100, name)
    const order = (): string[] => basket.list().map((item) => item.thumbnail)

    expect(basket.move(3, 0)).toBe(true)
    expect(order()).toEqual(['c', 'a', 'b'])
    expect(basket.move(3, 99)).toBe(true) // clamped to the end
    expect(order()).toEqual(['a', 'b', 'c'])
    expect(basket.move(42, 0)).toBe(false)
    expect(basket.remove(2)).toBe(true)
    expect(basket.remove(2)).toBe(false)
    expect(order()).toEqual(['a', 'c'])
    basket.clear()
    expect(basket.list()).toEqual([])
  })

  it('is full at the picture limit and at the size limit', () => {
    const { basket } = setup()
    for (let i = 0; i < MAX_BASKET_ITEMS; i++) {
      expect(basket.add(picture(50, 1), 50, 100, '')).toBe(true)
    }
    expect(basket.add(picture(50, 1), 50, 100, '')).toBe(false)

    const big = setup().basket
    const half = Buffer.alloc(MAX_BASKET_BYTES / 2, 1)
    expect(big.add(half, 10, 10, '')).toBe(true)
    expect(big.add(half, 10, 10, '')).toBe(true)
    expect(big.add(picture(50, 1), 50, 100, '')).toBe(false)
  })

  it('refuses an empty or sizeless picture', () => {
    const { basket } = setup()
    expect(basket.add(Buffer.alloc(0), 10, 10, '')).toBe(false)
    expect(basket.add(picture(50, 1), 0, 100, '')).toBe(false)
  })

  it('saves one PDF into Documents\\Teneke, names it itself, and empties', async () => {
    const { basket, documents, saved } = setup()
    basket.add(picture(50, 3), 50, 300, '')
    basket.add(picture(60, 4), 60, 400, '')

    const result = await basket.save('continuous')
    expect(result).toEqual({ ok: true, fileName: 'Teneke 2026-11-15 10.05.07.pdf', pages: 2 })
    expect(readdirSync(join(documents, 'Teneke'))).toEqual(['Teneke 2026-11-15 10.05.07.pdf'])
    const text = readFileSync(join(documents, 'Teneke', result.fileName ?? '')).toString('latin1')
    expect(text.startsWith('%PDF-1.4')).toBe(true)
    expect(text).toContain('/Count 2')
    // In basket order, each picture whole.
    expect(text.indexOf('jpeg 50x300')).toBeGreaterThan(0)
    expect(text.indexOf('jpeg 60x400')).toBeGreaterThan(text.indexOf('jpeg 50x300'))
    expect(basket.list()).toEqual([])
    expect(saved).toHaveBeenCalledWith(join(documents, 'Teneke', 'Teneke 2026-11-15 10.05.07.pdf'))
  })

  it('A4: a long picture becomes several pages', async () => {
    const { basket } = setup()
    basket.add(picture(200, 90), 200, 9000, '')
    const result = await basket.save('a4')
    expect(result.ok).toBe(true)
    expect(result.pages).toBeGreaterThan(1)
  })

  it('never overwrites: a second PDF in the same second gets another name', async () => {
    const { basket, documents } = setup()
    basket.add(picture(50, 1), 50, 100, '')
    await basket.save('a4')
    basket.add(picture(50, 1), 50, 100, '')
    const second = await basket.save('a4')
    expect(second.fileName).toBe('Teneke 2026-11-15 10.05.07 (1).pdf')
    expect(readdirSync(join(documents, 'Teneke'))).toHaveLength(2)
  })

  it('an empty basket, or pictures that cannot be read, write nothing', async () => {
    const { basket, documents } = setup()
    expect(await basket.save('a4')).toEqual({ ok: false, fileName: null, pages: 0 })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    basket.add(Buffer.from([0, 1, 2]), 10, 10, '')
    expect((await basket.save('a4')).ok).toBe(false)
    warn.mockRestore()
    expect(readdirSync(documents)).toEqual([])
    // Nothing was written, so nothing is thrown away either.
    expect(basket.list()).toHaveLength(1)
  })
})

describe('PDF IPC arguments, setting and notices', () => {
  it('accepts ids, positions and the two layouts only', () => {
    expect(pdfItemArgs.safeParse([1]).success).toBe(true)
    expect(pdfMoveArgs.safeParse([1, 0]).success).toBe(true)
    expect(pdfSaveArgs.safeParse(['a4']).success).toBe(true)
    expect(pdfSaveArgs.safeParse(['continuous']).success).toBe(true)
    const bad: [{ safeParse: (value: unknown) => { success: boolean } }, unknown[]][] = [
      [pdfItemArgs, []],
      [pdfItemArgs, [0]],
      [pdfItemArgs, ['1']],
      [pdfItemArgs, [1, 2]],
      [pdfMoveArgs, [1]],
      [pdfMoveArgs, [1, -1]],
      [pdfMoveArgs, [1, 1.5]],
      [pdfMoveArgs, [1, 1_000_000]],
      [pdfSaveArgs, []],
      [pdfSaveArgs, ['letter']],
      [pdfSaveArgs, ['a4', 'C:\\Users\\x.pdf']],
      [pdfSaveArgs, [{ path: 'x' }]]
    ]
    for (const [schema, args] of bad) expect(schema.safeParse(args).success).toBe(false)
  })

  it('"pdf" is a screenshot action like copy and save', () => {
    expect(captureFinishArgs.safeParse(['pdf', { kind: 'all' }]).success).toBe(true)
    expect(captureFinishArgs.safeParse(['pdf', { kind: 'full-page' }]).success).toBe(true)
  })

  it('the layout is remembered as a setting (A4 by default)', () => {
    expect(DEFAULT_SETTINGS.pdfLayout).toBe('a4')
    expect(parseSetting('pdfLayout', 'continuous')).toEqual({ ok: true, value: 'continuous' })
    expect(parseSetting('pdfLayout', 'letter')).toEqual({ ok: false })
    expect(PDF_LAYOUT_CHOICES.map((choice) => choice.id)).toEqual(['a4', 'continuous'])
  })

  it('names the file like the other captures', () => {
    expect(captureFileName(new Date(2026, 10, 3, 9, 5, 7), 'pdf')).toBe(
      'Teneke 2026-11-03 09.05.07.pdf'
    )
  })

  it('tells the user what happened', () => {
    const ok = { ok: true, fileName: null, cutOff: false }
    expect(captureNotice(ok, 'pdf')).toBe('PDF sepetine eklendi')
    expect(captureNotice({ ...ok, cutOff: true }, 'pdf')).toContain('sonu kesildi')
    expect(
      captureNotice({ ok: false, fileName: null, cutOff: false, basketFull: true }, 'pdf')
    ).toBe('PDF sepeti dolu; önce sepeti kaydet ya da boşalt')
    expect(captureNotice({ ok: false, fileName: null, cutOff: false }, 'pdf')).toBe(
      'Görüntü PDF sepetine eklenemedi'
    )
    expect(pdfNotice({ ok: true, fileName: 'a.pdf', pages: 3 })).toBe(
      'Kaydedildi: Belgeler\\Teneke\\a.pdf (3 sayfa)'
    )
    expect(pdfNotice({ ok: false, fileName: null, pages: 0 })).toBe('PDF kaydedilemedi')
  })
})
