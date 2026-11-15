/**
 * A minimal PDF writer for pages that each show one JPEG picture. Pure (no
 * Electron, no package): only what a picture PDF needs — a catalog, the page
 * tree, and per page a content stream placing one image (JPEG = DCTDecode,
 * stored as it is). Unit tested.
 */

/** A JPEG and its size in pixels. */
export interface PdfPicture {
  jpeg: Buffer
  width: number
  height: number
}

/** One page: its size and where the picture goes, all in points (1/72 inch). */
export interface PdfPage {
  width: number
  height: number
  picture: PdfPicture
  /** Bottom-left corner and size of the picture on the page (PDF's y grows upward). */
  x: number
  y: number
  drawWidth: number
  drawHeight: number
}

/** The largest page side PDF readers accept (200 inches). */
export const MAX_PDF_PAGE_PT = 14_400

const num = (value: number): string => {
  // PDF numbers: plain decimals, no exponent, at most two decimals.
  const rounded = Math.round(value * 100) / 100
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2)
}

const pad = (value: number, length = 2): string => String(value).padStart(length, '0')

/** "D:20261115103000Z" (UTC). */
function pdfDate(date: Date): string {
  return (
    `D:${pad(date.getUTCFullYear(), 4)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  )
}

/** Builds the file. Throws on an empty page list or an impossible page. */
export function writePdf(pages: readonly PdfPage[], created: Date): Buffer {
  if (pages.length === 0) throw new Error('A PDF needs at least one page')
  for (const page of pages) {
    const sizes = [page.width, page.height, page.drawWidth, page.drawHeight]
    if (sizes.some((size) => !Number.isFinite(size) || size <= 0)) {
      throw new Error('PDF page with an impossible size')
    }
    if (page.width > MAX_PDF_PAGE_PT || page.height > MAX_PDF_PAGE_PT) {
      throw new Error('PDF page larger than readers accept')
    }
    if (page.picture.jpeg.length === 0) throw new Error('PDF page without a picture')
  }

  const chunks: Buffer[] = []
  const offsets: number[] = []
  let length = 0
  const push = (data: Buffer | string): void => {
    const bytes = typeof data === 'string' ? Buffer.from(data, 'latin1') : data
    chunks.push(bytes)
    length += bytes.length
  }
  /** Starts object `id` (ids are handed out in order, from 1). */
  const object = (id: number, body: string, stream?: Buffer): void => {
    offsets[id] = length
    push(`${String(id)} 0 obj\n${body}\n`)
    if (stream) {
      push('stream\n')
      push(stream)
      push('\nendstream\n')
    }
    push('endobj\n')
  }

  // 1 catalog, 2 page tree, 3 info, then three objects per page.
  const pageId = (index: number): number => 4 + index * 3
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')
  object(1, '<< /Type /Catalog /Pages 2 0 R >>')
  object(
    2,
    `<< /Type /Pages /Count ${String(pages.length)} /Kids [${pages
      .map((_page, index) => `${String(pageId(index))} 0 R`)
      .join(' ')}] >>`
  )
  object(3, `<< /Producer (Teneke) /CreationDate (${pdfDate(created)}) >>`)

  pages.forEach((page, index) => {
    const id = pageId(index)
    const content = Buffer.from(
      `q ${num(page.drawWidth)} 0 0 ${num(page.drawHeight)} ${num(page.x)} ${num(page.y)} cm /Im0 Do Q`,
      'latin1'
    )
    object(
      id,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(page.width)} ${num(page.height)}] ` +
        `/Resources << /XObject << /Im0 ${String(id + 2)} 0 R >> >> /Contents ${String(id + 1)} 0 R >>`
    )
    object(id + 1, `<< /Length ${String(content.length)} >>`, content)
    object(
      id + 2,
      `<< /Type /XObject /Subtype /Image /Width ${String(page.picture.width)} ` +
        `/Height ${String(page.picture.height)} /ColorSpace /DeviceRGB /BitsPerComponent 8 ` +
        `/Filter /DCTDecode /Length ${String(page.picture.jpeg.length)} >>`,
      page.picture.jpeg
    )
  })

  const count = 4 + pages.length * 3
  const xref = length
  push(`xref\n0 ${String(count)}\n0000000000 65535 f \n`)
  for (let id = 1; id < count; id++) push(`${pad(offsets[id] ?? 0, 10)} 00000 n \n`)
  push(
    `trailer\n<< /Size ${String(count)} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${String(xref)}\n%%EOF\n`
  )
  return Buffer.concat(chunks, length)
}
