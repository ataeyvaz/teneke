import { nativeImage, type NativeImage } from 'electron'
import type { Bitmap } from './bitmap'
import type { PdfImageTools } from './PdfBasket'

/** JPEG quality of the pictures inside a PDF (text stays crisp, files stay small). */
const JPEG_QUALITY = 90
/** Size of the preview the UI shows for a picture in the basket (pixels). */
const THUMBNAIL_WIDTH = 160
const THUMBNAIL_MAX_HEIGHT = 220

/** The basket's picture conversions, done with Electron's own image code. */
export const pdfImageTools: PdfImageTools = {
  decode(png: Buffer): Bitmap | null {
    const image = nativeImage.createFromBuffer(png, { scaleFactor: 1 })
    if (image.isEmpty()) return null
    const { width, height } = image.getSize(1)
    const data = image.toBitmap({ scaleFactor: 1 })
    if (width <= 0 || height <= 0 || data.length !== width * height * 4) return null
    return { width, height, data }
  },
  jpeg(bitmap: Bitmap): Buffer {
    return nativeImage
      .createFromBitmap(bitmap.data, { width: bitmap.width, height: bitmap.height, scaleFactor: 1 })
      .toJPEG(JPEG_QUALITY)
  }
}

/** A small preview of a picture: its top part, as a data: URL. */
export function pdfThumbnail(image: NativeImage): string {
  const { width, height } = image.getSize()
  if (width <= 0 || height <= 0) return ''
  const scaled = width > THUMBNAIL_WIDTH ? image.resize({ width: THUMBNAIL_WIDTH }) : image
  const size = scaled.getSize()
  const top =
    size.height > THUMBNAIL_MAX_HEIGHT
      ? scaled.crop({ x: 0, y: 0, width: size.width, height: THUMBNAIL_MAX_HEIGHT })
      : scaled
  return `data:image/jpeg;base64,${top.toJPEG(70).toString('base64')}`
}
