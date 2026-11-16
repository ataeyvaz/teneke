import type { WebContents } from 'electron'
import { ICON_SIZE, type IconSource } from './favicons'

/** Its own world (ad blocker 1000001, translation 1000002, login check 1000003). */
const ICON_WORLD_ID = 1_000_004

/**
 * Decodes an icon inside the site's own sandboxed page process (an isolated
 * world the page cannot see), never in the main process: the image file comes
 * from the site, and image decoders are complex. The bytes are handed in as
 * base64 inside a JSON string literal; the answer is a small PNG data:
 * address, which the caller checks (it is untrusted).
 */
export async function decodeInPage(contents: WebContents, source: IconSource): Promise<unknown> {
  if (contents.isDestroyed()) return null
  const base64 = Buffer.from(source.bytes).toString('base64')
  const code = `(async () => {
  const text = atob(${JSON.stringify(base64)})
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i)
  const bitmap = await createImageBitmap(new Blob([bytes]), {
    resizeWidth: ${String(ICON_SIZE)}, resizeHeight: ${String(ICON_SIZE)}, resizeQuality: 'high'
  })
  const canvas = new OffscreenCanvas(${String(ICON_SIZE)}, ${String(ICON_SIZE)})
  canvas.getContext('2d').drawImage(bitmap, 0, 0)
  bitmap.close()
  const png = await canvas.convertToBlob({ type: 'image/png' })
  return await new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => resolve(null)
    reader.readAsDataURL(png)
  })
})()`
  try {
    return await contents.executeJavaScriptInIsolatedWorld(ICON_WORLD_ID, [{ code }])
  } catch {
    return null // not an image the page process can decode, or the page went away
  }
}
