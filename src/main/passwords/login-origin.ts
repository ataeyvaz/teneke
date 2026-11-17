/**
 * Which pages a saved login belongs to: exactly one origin
 * ("https://giris.example.com"), never a look-alike. Only HTTPS, and plain
 * http on this computer's own addresses (local development and the tests,
 * which browsers treat as secure too).
 */
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

export function loginOrigin(pageUrl: string): string | null {
  let url: URL
  try {
    url = new URL(pageUrl)
  } catch {
    return null
  }
  if (url.protocol === 'https:') return url.origin
  if (url.protocol === 'http:' && LOOPBACK.has(url.hostname)) return url.origin
  return null
}

/** "https://www.example.com" -> "www.example.com" (what the bar and the list show). */
export function originLabel(origin: string): string {
  try {
    const url = new URL(origin)
    return url.port === '' ? url.hostname : `${url.hostname}:${url.port}`
  } catch {
    return origin
  }
}
