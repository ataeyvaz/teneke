import type { BeforeRequestRule } from './request-pipeline'

/**
 * Privacy shield (owner decision 2026-11-16, inspired by DuckDuckGo's link
 * tracking protection): tracking labels that ad networks and newsletters put
 * on links (utm_source, fbclid, gclid, ...) are removed before the page is
 * requested. Nothing else in the address changes: the order of the other
 * parameters, their spelling and the #fragment stay as they were.
 */

/** Parameters removed by name (compared in lower case). */
export const TRACKING_PARAMS: ReadonlySet<string> = new Set([
  // Google Ads / Analytics
  'gclid',
  'gclsrc',
  'dclid',
  'gbraid',
  'wbraid',
  '_ga',
  '_gl',
  // Meta (Facebook, Instagram)
  'fbclid',
  'igshid',
  'igsh',
  // Microsoft Ads, Yandex, X (Twitter), TikTok, LinkedIn
  'msclkid',
  'yclid',
  'ysclid',
  'twclid',
  'ttclid',
  'li_fat_id',
  // Mailchimp, HubSpot, Marketo, Vero, Omeda, Pinterest
  'mc_cid',
  'mc_eid',
  '_hsenc',
  '_hsmi',
  'mkt_tok',
  'vero_id',
  'vero_conv',
  'oly_anon_id',
  'oly_enc_id',
  'epik',
  // Others widely used for tracking only
  '_openstat',
  'rb_clickid',
  's_cid',
  'srsltid'
])

/** Parameter name prefixes removed (utm_source, utm_medium, ...). */
const TRACKING_PREFIXES = ['utm_'] as const

export function isTrackingParam(name: string): boolean {
  const lower = name.toLowerCase()
  return TRACKING_PARAMS.has(lower) || TRACKING_PREFIXES.some((prefix) => lower.startsWith(prefix))
}

/**
 * The address without tracking parameters, or null when nothing changes (no
 * such parameter, not a web address, or not parseable).
 */
export function withoutTrackingParams(raw: string): string | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  if (url.search.length < 2) return null
  // Work on the raw query: URLSearchParams would re-encode the parameters
  // that stay (e.g. "%20" -> "+"), and some sites read them literally.
  const parts = url.search.slice(1).split('&')
  const kept = parts.filter((part) => {
    const name = part.split('=', 1)[0] ?? ''
    let decoded = name
    try {
      decoded = decodeURIComponent(name.replace(/\+/g, ' '))
    } catch {
      // A malformed name is kept as it is.
    }
    return !isTrackingParam(decoded)
  })
  if (kept.length === parts.length) return null
  url.search = kept.length > 0 ? `?${kept.join('&')}` : ''
  return url.toString()
}

/**
 * onBeforeRequest rule (RequestPipeline): page loads (the main page of a tab,
 * GET only; a form's POST must keep its body) go to the clean address while
 * `isEnabled()` (the setting) is on.
 */
export function trackingParamsRule(isEnabled: () => boolean): BeforeRequestRule {
  return (details) => {
    if (details.resourceType !== 'mainFrame' || details.method !== 'GET' || !isEnabled()) {
      return null
    }
    const redirectURL = withoutTrackingParams(details.url)
    return redirectURL === null ? null : { redirectURL }
  }
}
