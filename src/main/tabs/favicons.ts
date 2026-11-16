/**
 * Site icons (favicons) for the tab strip. The page names its icons; the
 * main process fetches one with the tab's own session (a private window's
 * icons stay in its in-memory session); the site's own sandboxed page
 * process decodes it (page-icon-decode.ts) into a small PNG, which main
 * checks and hands the UI as a data: address. The UI never loads anything
 * from a site, and the main process never decodes a site's image.
 */

/** Larger icon files are not used. */
export const MAX_ICON_BYTES = 256 * 1024
/** Icons are drawn at 16 px; 32 px keeps them sharp on high-DPI screens. */
export const ICON_SIZE = 32
/** At most this many of the page's icon addresses are tried. */
export const MAX_CANDIDATES = 4
/** Icons kept in memory (per window), by icon address. */
export const MAX_CACHED_ICONS = 200
export const ICON_TIMEOUT_MS = 10_000

const PNG_DATA_URL = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/

/** The page's icon addresses worth trying: http(s) and inline images only. */
export function faviconCandidates(urls: readonly string[]): string[] {
  const picked: string[] = []
  for (const raw of urls) {
    if (picked.length >= MAX_CANDIDATES) break
    if (typeof raw !== 'string' || picked.includes(raw)) continue
    if (/^data:image\//i.test(raw)) {
      if (raw.length <= MAX_ICON_BYTES * 2) picked.push(raw)
      continue
    }
    try {
      const url = new URL(raw)
      if (url.protocol === 'https:' || url.protocol === 'http:') picked.push(url.href)
    } catch {
      // not an address
    }
  }
  return picked
}

/** Only a PNG data: address (what the decoder produces) is sent to the UI. */
export function isIconDataUrl(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_ICON_BYTES * 2 && PNG_DATA_URL.test(value)
}

/** Image bytes from the site (fetched, or an inline base64 data: image). */
export interface IconSource {
  bytes: Uint8Array
}

/** Turns site image bytes into a small PNG data: address (untrusted answer; checked here). */
export type IconDecoder = (source: IconSource) => Promise<unknown>

export interface FaviconDeps {
  /** Fetches an icon (the tab's session, no cookies). */
  fetch: (url: string, signal: AbortSignal) => Promise<Response>
}

/** The bytes of an inline base64 image ("data:image/png;base64,..."); null otherwise. */
export function inlineImageBytes(url: string): Uint8Array | null {
  const match = /^data:image\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/]*={0,2})$/i.exec(url)
  if (!match?.[1]) return null
  const bytes = new Uint8Array(Buffer.from(match[1], 'base64'))
  return bytes.byteLength > 0 && bytes.byteLength <= MAX_ICON_BYTES ? bytes : null
}

/**
 * Loads and remembers site icons for one window. Decoding is the caller's
 * (the page's own sandboxed process); only a PNG data: address is kept.
 */
export class FaviconLoader {
  private readonly cache = new Map<string, string | null>()
  private readonly loading = new Map<string, Promise<string | null>>()

  constructor(private readonly deps: FaviconDeps) {}

  /** The first of the page's icons that loads, as a PNG data: address; null if none. */
  async load(urls: readonly string[], decode: IconDecoder): Promise<string | null> {
    for (const url of faviconCandidates(urls)) {
      const icon = await this.one(url, decode)
      if (icon !== null) return icon
    }
    return null
  }

  private one(url: string, decode: IconDecoder): Promise<string | null> {
    if (this.cache.has(url)) {
      const icon = this.cache.get(url) ?? null
      // Most recently used last (the oldest is dropped first).
      this.cache.delete(url)
      this.cache.set(url, icon)
      return Promise.resolve(icon)
    }
    const pending = this.loading.get(url)
    if (pending) return pending
    const task = this.fetchIcon(url, decode)
      .catch((error: unknown) => {
        console.warn('[favicon] Could not load a site icon:', error)
        return null
      })
      .then((icon) => {
        this.loading.delete(url)
        this.cache.set(url, icon)
        while (this.cache.size > MAX_CACHED_ICONS) {
          const oldest = this.cache.keys().next().value
          if (oldest === undefined) break
          this.cache.delete(oldest)
        }
        return icon
      })
    this.loading.set(url, task)
    return task
  }

  private async fetchIcon(url: string, decode: IconDecoder): Promise<string | null> {
    if (url.startsWith('data:')) {
      const bytes = inlineImageBytes(url)
      return bytes === null ? null : checked(await decode({ bytes }))
    }
    const response = await this.deps.fetch(url, AbortSignal.timeout(ICON_TIMEOUT_MS))
    if (!response.ok) return null
    const declared = Number(response.headers.get('content-length') ?? '0')
    if (declared > MAX_ICON_BYTES) return null
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_ICON_BYTES) return null
    return checked(await decode({ bytes }))
  }
}

function checked(icon: unknown): string | null {
  return isIconDataUrl(icon) ? icon : null
}
