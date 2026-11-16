/** Pure helpers for what the toolbar shows. Unit tested. */

export type Security = 'secure' | 'insecure' | 'none'

function parse(url: string): URL | null {
  try {
    return new URL(url)
  } catch {
    return null
  }
}

/** Connection state shown next to the address: https = secure, http = not secure. */
export function securityOf(url: string): Security {
  const parsed = parse(url)
  if (!parsed) return 'none'
  if (parsed.protocol === 'https:') return 'secure'
  if (parsed.protocol === 'http:') return 'insecure'
  return 'none'
}

/** Short, readable form of a URL: no scheme, no trailing slash on bare hosts. */
export function formatDisplayUrl(url: string): string {
  const parsed = parse(url)
  if (!parsed || (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')) return url
  const rest = `${parsed.host}${parsed.pathname}${parsed.search}${parsed.hash}`
  return rest.endsWith('/') && parsed.pathname === '/' && !parsed.search && !parsed.hash
    ? rest.slice(0, -1)
    : rest
}

/** The site part of an http(s) URL ("www." dropped), or "" for anything else. */
export function siteOf(url: string): string {
  const parsed = parse(url)
  if (!parsed || (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')) return ''
  return parsed.host.replace(/^www\./, '')
}

/**
 * Text shown in the address bar while the user is NOT typing: the site, never
 * the page title (a page can set any title, e.g. "Google — Sign in").
 */
export function addressBarLabel(url: string): string {
  return siteOf(url) || formatDisplayUrl(url)
}

/** Text shown on a tab: the page title, else the site, else "Yeni sekme". */
export function tabLabel(title: string, url: string): string {
  const trimmedTitle = title.trim()
  if (trimmedTitle !== '') return trimmedTitle
  return siteOf(url) || formatDisplayUrl(url) || 'Yeni sekme'
}

/** A site icon from main: a small PNG data: address, nothing else. */
export function isIconDataUrl(value: string): boolean {
  return /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
}

/** One letter standing in for the site icon until (or when no) icon loads. */
export function tabInitial(url: string): string {
  const site = siteOf(url)
  const letter = site.match(/\p{L}|\p{N}/u)?.[0]
  return letter ? letter.toLocaleUpperCase('tr-TR') : '•'
}

/** Window title: "Page title — Teneke". */
export function windowTitle(title: string): string {
  const trimmedTitle = title.trim()
  return trimmedTitle !== '' ? `${trimmedTitle} — Teneke` : 'Teneke'
}
