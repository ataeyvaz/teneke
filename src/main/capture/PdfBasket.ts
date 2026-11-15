import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { PdfBasketItem, PdfLayout, PdfSaveResult } from '@shared/capture'
import { uniquePath } from '../downloads/download-location'
import { cropBitmap, type Bitmap } from './bitmap'
import { captureFileName, CAPTURE_FOLDER_NAME } from './capture-files'
import { findBlankRow, planA4, planContinuous } from './pdf-layout'
import { writePdf, type PdfPage } from './pdf-writer'

/** Picture conversions the basket needs (Electron's nativeImage in the app). */
export interface PdfImageTools {
  /** PNG -> raw pixels; null when the picture cannot be read. */
  decode(png: Buffer): Bitmap | null
  /** Raw pixels -> JPEG. */
  jpeg(bitmap: Bitmap): Buffer
}

export interface PdfBasketOptions {
  tools: PdfImageTools
  /** The user's Documents folder (app.getPath('documents')). */
  documentsDir: () => string
  /** The basket changed: what the UI shows. */
  onChange?: (items: PdfBasketItem[]) => void
  /** A PDF was written to this path. */
  onSaved?: (path: string) => void
  now?: () => Date
}

interface Entry extends PdfBasketItem {
  png: Buffer
}

/** At most this many pictures wait in the basket. */
export const MAX_BASKET_ITEMS = 50
/** ...and at most this many bytes of (PNG compressed) pictures. */
export const MAX_BASKET_BYTES = 300 * 1024 * 1024

/**
 * "PDF'e ekle": screenshots collected for one PDF. Lives in the main process
 * and in memory only (gone when the browser closes); the UI sees small
 * previews and names pictures by id. The file's name and folder
 * (Documents\Teneke) are chosen here, never by the UI.
 */
export class PdfBasket {
  private entries: Entry[] = []
  private nextId = 1
  private saving = false
  private readonly now: () => Date

  constructor(private readonly options: PdfBasketOptions) {
    this.now = options.now ?? ((): Date => new Date())
  }

  list(): PdfBasketItem[] {
    return this.entries.map(({ id, width, height, thumbnail }) => ({
      id,
      width,
      height,
      thumbnail
    }))
  }

  /** Adds a picture (PNG, `width` x `height` pixels); false when the basket is full. */
  add(png: Buffer, width: number, height: number, thumbnail: string): boolean {
    const bytes = this.entries.reduce((sum, entry) => sum + entry.png.length, 0)
    if (
      png.length === 0 ||
      width <= 0 ||
      height <= 0 ||
      this.entries.length >= MAX_BASKET_ITEMS ||
      bytes + png.length > MAX_BASKET_BYTES
    ) {
      return false
    }
    this.entries.push({ id: this.nextId++, png, width, height, thumbnail })
    this.changed()
    return true
  }

  remove(id: number): boolean {
    const before = this.entries.length
    this.entries = this.entries.filter((entry) => entry.id !== id)
    if (this.entries.length === before) return false
    this.changed()
    return true
  }

  /** Moves picture `id` to position `toIndex` (clamped to the list). */
  move(id: number, toIndex: number): boolean {
    const from = this.entries.findIndex((entry) => entry.id === id)
    const entry = this.entries[from]
    if (!entry) return false
    const to = Math.max(0, Math.min(this.entries.length - 1, Math.floor(toIndex)))
    if (to === from) return true
    this.entries.splice(from, 1)
    this.entries.splice(to, 0, entry)
    this.changed()
    return true
  }

  clear(): void {
    if (this.entries.length === 0) return
    this.entries = []
    this.changed()
  }

  /** Writes all pictures, in order, into one PDF; the basket empties on success. */
  async save(layout: PdfLayout): Promise<PdfSaveResult> {
    const failed: PdfSaveResult = { ok: false, fileName: null, pages: 0 }
    if (this.saving || this.entries.length === 0) return failed
    this.saving = true
    const saved = [...this.entries]
    try {
      const pages: PdfPage[] = []
      for (const entry of saved) {
        // One picture at a time: a decoded full page is tens of megabytes.
        const bitmap = this.options.tools.decode(entry.png)
        if (!bitmap) {
          console.warn('[pdf] A picture could not be read; left out of the PDF')
          continue
        }
        const plans =
          layout === 'a4'
            ? planA4(bitmap.width, bitmap.height, (from, to) => findBlankRow(bitmap, from, to))
            : planContinuous(bitmap.width, bitmap.height)
        for (const plan of plans) {
          const part = cropBitmap(bitmap, {
            x: 0,
            y: plan.top,
            width: bitmap.width,
            height: plan.rows
          })
          if (!part) continue
          pages.push({
            width: plan.pageWidth,
            height: plan.pageHeight,
            picture: {
              jpeg: this.options.tools.jpeg(part),
              width: part.width,
              height: part.height
            },
            x: plan.x,
            y: plan.y,
            drawWidth: plan.drawWidth,
            drawHeight: plan.drawHeight
          })
        }
        // Let the window breathe between pictures.
        await new Promise<void>((resolve) => {
          setImmediate(resolve)
        })
      }
      if (pages.length === 0) return failed
      const dir = join(this.options.documentsDir(), CAPTURE_FOLDER_NAME)
      await mkdir(dir, { recursive: true })
      const path = uniquePath(dir, captureFileName(this.now(), 'pdf'), existsSync)
      // 'wx': never overwrite, even if a file appeared since uniquePath looked.
      await writeFile(path, writePdf(pages, this.now()), { flag: 'wx' })
      console.info('[pdf] PDF saved:', path)
      // Pictures added while saving stay for the next PDF.
      this.entries = this.entries.filter((entry) => !saved.includes(entry))
      this.changed()
      this.options.onSaved?.(path)
      return { ok: true, fileName: path.slice(dir.length + 1), pages: pages.length }
    } catch (error) {
      console.error('[pdf] Saving the PDF failed:', error)
      return failed
    } finally {
      this.saving = false
    }
  }

  private changed(): void {
    this.options.onChange?.(this.list())
  }
}
