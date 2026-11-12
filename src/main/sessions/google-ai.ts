import type { Session } from 'electron'

/**
 * "Google'da yapay zeka özetini gizle" (owner request 2026-11-12): Google web
 * searches are opened in Google's plain "Web" results view (udm=14), which
 * has no AI Overview and no AI Mode. udm=14 is unofficial but widely used;
 * Google may change it.
 */

/** google.com, google.com.tr, google.de, google.co.uk, ... (optionally www.) */
const GOOGLE_HOST = /^(?:www\.)?google\.(?:[a-z]{2,3}|com?\.[a-z]{2})$/

/**
 * The same search in the "Web" view, or null when nothing should change:
 * not a Google search, or the user already picked a view (udm=..., e.g.
 * images, or the old tbm=... tabs).
 */
export function withoutGoogleAi(raw: string): string | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  if (!GOOGLE_HOST.test(url.hostname.toLowerCase())) return null
  if (url.pathname !== '/search') return null
  if (!url.searchParams.has('q')) return null
  if (url.searchParams.has('udm') || url.searchParams.has('tbm')) return null
  url.searchParams.set('udm', '14')
  return url.toString()
}

/**
 * Redirects page loads of Google searches to the "Web" view while
 * `isEnabled()` (the setting) is on. Electron allows one onBeforeRequest
 * listener per session: the ad blocker (Phase 4) must chain with this one.
 */
export function installGoogleAiFilter(ses: Session, isEnabled: () => boolean): void {
  ses.webRequest.onBeforeRequest({ urls: ['*://*/search*'] }, (details, callback) => {
    if (details.resourceType === 'mainFrame' && isEnabled()) {
      const redirectURL = withoutGoogleAi(details.url)
      if (redirectURL !== null) {
        callback({ redirectURL })
        return
      }
    }
    callback({})
  })
}
