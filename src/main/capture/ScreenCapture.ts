import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  clipboard,
  ClipboardItem,
  nativeImage,
  shell,
  type NativeImage,
  type WebContents
} from 'electron'
import { z } from 'zod'
import type { CaptureAction, CaptureFrame, CaptureResult, CaptureTarget } from '@shared/capture'
import type { Rect } from '@shared/ipc'
import { uniquePath } from '../downloads/download-location'
import { composeBitmaps, cropBitmap, toPixelRect, type Bitmap, type ComposePart } from './bitmap'
import { CAPTURE_FOLDER_NAME, captureFileName, MAX_FULL_PAGE_HEIGHT_PX } from './capture-files'
import { pdfThumbnail } from './pdf-image-tools'

/** One pane of the page area: a website, or a page the UI draws (start, error). */
export interface CapturePane {
  bounds: Rect
  /** The website shown there; null when the UI draws this pane. */
  page: WebContents | null
}

/** What the window shows in its page area (implemented by TabManager). */
export interface CaptureSource {
  capturePanes(): { content: Rect; panes: CapturePane[] }
  /** While frozen the pages are hidden and the UI draws the picture instead. */
  setCaptureFrozen(frozen: boolean): void
}

export interface ScreenCaptureOptions {
  source: CaptureSource
  /** The browser UI view (covers the whole window; draws UI-made pages). */
  ui: WebContents
  /** The user's Pictures folder (app.getPath('pictures')). */
  picturesDir: () => string
  /** Device pixels per DIP of the display the window is on (e.g. 1.25). */
  displayScale: () => number
  /** "PDF'e ekle": where pictures for a PDF are collected (PdfBasket). */
  basket: {
    add(png: Buffer, width: number, height: number, thumbnail: string): boolean
  }
  now?: () => Date
}

/** Dark background between split panes (the window's own colour), BGRA. */
const GAP_COLOUR = [0x17, 0x17, 0x17, 0xff] as const

const PNG_DATA_URL = 'data:image/png;base64,'

/**
 * Screenshots of one window's page area. Everything happens here, in the main
 * process: capturing, cutting, the clipboard and the file. The UI only
 * receives a picture to draw while the user selects, and sends a rectangle.
 * Only the page area is taken: the browser's own bars never appear.
 */
export class ScreenCapture {
  /** The frozen picture (device pixels) while the UI shows the selection screen. */
  private frozen: { bitmap: Bitmap; scale: number } | null = null
  private lastSaved: string | null = null
  private readonly now: () => Date

  constructor(private readonly options: ScreenCaptureOptions) {
    this.now = options.now ?? ((): Date => new Date())
  }

  /** Captures the page area and freezes it (the pages hide behind the picture). */
  async start(): Promise<CaptureFrame | null> {
    this.cancel()
    const { content, panes } = this.options.source.capturePanes()
    if (content.width <= 0 || content.height <= 0) return null
    const shots = await Promise.all(
      panes.map(async (pane) => ({ pane, image: await this.capturePane(pane) }))
    )
    const scale = shots.map(({ image }) => scaleOf(image)).find((value) => value > 0) ?? 1
    const parts: ComposePart[] = []
    for (const { pane, image } of shots) {
      const bitmap = bitmapOf(image)
      if (!bitmap) continue
      parts.push({
        bitmap,
        x: Math.round((pane.bounds.x - content.x) * scale),
        y: Math.round((pane.bounds.y - content.y) * scale)
      })
    }
    if (parts.length === 0) return null
    const bitmap = composeBitmaps(
      Math.round(content.width * scale),
      Math.round(content.height * scale),
      parts,
      GAP_COLOUR
    )
    this.frozen = { bitmap, scale }
    this.options.source.setCaptureFrozen(true)
    return {
      image: PNG_DATA_URL + toImage(bitmap).toPNG().toString('base64'),
      width: content.width,
      height: content.height
    }
  }

  /** Copies or saves the chosen part, then unfreezes the page area. */
  async finish(action: CaptureAction, target: CaptureTarget): Promise<CaptureResult> {
    const frozen = this.frozen
    this.cancel()
    if (target.kind === 'full-page') return this.fullPage(action)
    if (!frozen) return { ok: false, fileName: null, cutOff: false }
    const bitmap =
      target.kind === 'all'
        ? frozen.bitmap
        : cropBitmap(frozen.bitmap, toPixelRect(target.rect, frozen.scale))
    if (!bitmap) return { ok: false, fileName: null, cutOff: false }
    return this.deliver(action, toImage(bitmap), null, false)
  }

  /** Leaves the selection screen without taking anything. */
  cancel(): void {
    if (this.frozen === null) return
    this.frozen = null
    this.options.source.setCaptureFrozen(false)
  }

  /** A screen recording was saved: "Klasörde göster" shows it from now on. */
  rememberSaved(path: string): void {
    this.lastSaved = path
  }

  /** "Klasörde göster" for the last saved screenshot (a path main chose itself). */
  showLastSaved(): boolean {
    if (this.lastSaved === null || !existsSync(this.lastSaved)) return false
    shell.showItemInFolder(this.lastSaved)
    return true
  }

  /**
   * One pane's picture. A page that has not painted yet (still loading)
   * makes Chromium fail ("UnknownVizError"): then what the window shows
   * there is taken from the UI view instead, and if even that fails the
   * pane stays empty (logged) rather than failing the whole screenshot.
   */
  private async capturePane(pane: CapturePane): Promise<NativeImage> {
    if (pane.page && !pane.page.isDestroyed()) {
      try {
        return await pane.page.capturePage()
      } catch (error) {
        console.warn('[capture] Page could not be captured, using the window instead:', error)
      }
    }
    // A page the UI draws (start page, error page): the UI view covers the
    // whole window, so its own coordinates are window coordinates.
    try {
      return await this.options.ui.capturePage(pane.bounds)
    } catch (error) {
      console.warn('[capture] Pane could not be captured:', error)
      return nativeImage.createEmpty()
    }
  }

  /** The whole page of every pane (below the fold too), side by side. */
  private async fullPage(action: CaptureAction): Promise<CaptureResult> {
    const { content, panes } = this.options.source.capturePanes()
    const shots: { pane: CapturePane; png: Buffer; cutOff: boolean }[] = []
    for (const pane of panes) {
      if (pane.page && !pane.page.isDestroyed()) {
        shots.push({ pane, ...(await captureWholePage(pane.page, this.options.displayScale())) })
      } else {
        shots.push({ pane, png: (await this.capturePane(pane)).toPNG(), cutOff: false })
      }
    }
    const cutOff = shots.some((shot) => shot.cutOff)
    const first = shots[0]
    if (!first) return { ok: false, fileName: null, cutOff: false }
    // One pane: the PNG straight from Chromium, not decoded and re-encoded.
    if (shots.length === 1) {
      return this.deliver(action, nativeImage.createFromBuffer(first.png), first.png, cutOff)
    }
    const decoded = shots.map((shot) => ({ ...shot, bitmap: bitmapOf(imageFromPng(shot.png)) }))
    const scale = scaleFromWidth(decoded[0]?.bitmap?.width ?? 0, first.pane.bounds.width)
    const parts: ComposePart[] = []
    let height = 0
    for (const shot of decoded) {
      if (!shot.bitmap) continue
      parts.push({
        bitmap: shot.bitmap,
        x: Math.round((shot.pane.bounds.x - content.x) * scale),
        y: 0
      })
      height = Math.max(height, shot.bitmap.height)
    }
    if (parts.length === 0) return { ok: false, fileName: null, cutOff: false }
    const bitmap = composeBitmaps(Math.round(content.width * scale), height, parts, GAP_COLOUR)
    return this.deliver(action, toImage(bitmap), null, cutOff)
  }

  private async deliver(
    action: CaptureAction,
    image: NativeImage,
    png: Buffer | null,
    cutOff: boolean
  ): Promise<CaptureResult> {
    if (image.isEmpty()) return { ok: false, fileName: null, cutOff }
    if (action === 'pdf') {
      // Images here are at scale 1: their size is their size in pixels.
      const { width, height } = image.getSize()
      const added = this.options.basket.add(
        png ?? image.toPNG(),
        width,
        height,
        pdfThumbnail(image)
      )
      return added
        ? { ok: true, fileName: null, cutOff }
        : { ok: false, fileName: null, cutOff, basketFull: true }
    }
    if (action === 'copy') {
      const bytes = png ?? image.toPNG()
      await clipboard.write([
        new ClipboardItem({ 'image/png': new Blob([new Uint8Array(bytes)], { type: 'image/png' }) })
      ])
      return { ok: true, fileName: null, cutOff }
    }
    const dir = join(this.options.picturesDir(), CAPTURE_FOLDER_NAME)
    await mkdir(dir, { recursive: true })
    const path = uniquePath(dir, captureFileName(this.now(), 'png'), existsSync)
    // 'wx': never overwrite, even if a file appeared since uniquePath looked.
    await writeFile(path, png ?? image.toPNG(), { flag: 'wx' })
    this.lastSaved = path
    console.info('[capture] Screenshot saved:', path)
    return { ok: true, fileName: path.slice(dir.length + 1), cutOff }
  }
}

/** Chromium's answer to Page.getLayoutMetrics (only what is used). */
const layoutMetrics = z.object({
  cssContentSize: z.object({ height: z.number().nonnegative() }),
  cssLayoutViewport: z.object({ clientWidth: z.number().positive() })
})
const screenshotReply = z.object({ data: z.string() })

/**
 * The whole page, below the fold too, through Chromium's own screenshot
 * command (Electron's documented debugger API). Attached only for this one
 * command and detached right after; fixed commands, no page input. The width
 * is the visible width (a page that overflows sideways is not widened); very
 * long pages are cut off at MAX_FULL_PAGE_HEIGHT_PX.
 */
async function captureWholePage(
  page: WebContents,
  displayScale: number
): Promise<{ png: Buffer; cutOff: boolean }> {
  const dbg = page.debugger
  if (dbg.isAttached()) throw new Error('Page is being inspected; full-page capture unavailable')
  dbg.attach('1.3')
  try {
    const metrics = layoutMetrics.parse(await dbg.sendCommand('Page.getLayoutMetrics'))
    const width = Math.ceil(metrics.cssLayoutViewport.clientWidth)
    // Image pixels per CSS pixel: the display's scale times the page zoom.
    const scale = Math.max(1, displayScale * page.getZoomFactor())
    const maxHeight = Math.floor(MAX_FULL_PAGE_HEIGHT_PX / scale)
    const fullHeight = Math.max(1, Math.ceil(metrics.cssContentSize.height))
    const height = Math.min(fullHeight, maxHeight)
    const reply = screenshotReply.parse(
      await dbg.sendCommand('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
        fromSurface: true,
        clip: { x: 0, y: 0, width, height, scale: 1 }
      })
    )
    return { png: Buffer.from(reply.data, 'base64'), cutOff: fullHeight > maxHeight }
  } finally {
    try {
      dbg.detach()
    } catch (error) {
      console.warn('[capture] Could not detach from the page:', error)
    }
  }
}

function scaleOf(image: NativeImage): number {
  return image.getScaleFactors()[0] ?? 1
}

/** Raw pixels of the image's own representation (no resampling). */
function bitmapOf(image: NativeImage): Bitmap | null {
  if (image.isEmpty()) return null
  const scale = scaleOf(image)
  const { width, height } = image.getSize(scale)
  const data = image.toBitmap({ scaleFactor: scale })
  if (width <= 0 || height <= 0 || data.length !== width * height * 4) {
    console.warn('[capture] Unexpected image layout:', width, height, data.length)
    return null
  }
  return { width, height, data }
}

/** Pixels as an image at scale 1: one image pixel = one file/clipboard pixel. */
function toImage(bitmap: Bitmap): NativeImage {
  return nativeImage.createFromBitmap(bitmap.data, {
    width: bitmap.width,
    height: bitmap.height,
    scaleFactor: 1
  })
}

function imageFromPng(png: Buffer): NativeImage {
  return nativeImage.createFromBuffer(png, { scaleFactor: 1 })
}

function scaleFromWidth(pixelWidth: number, dipWidth: number): number {
  return pixelWidth > 0 && dipWidth > 0 ? pixelWidth / dipWidth : 1
}
