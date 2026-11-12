// extractInPage() runs inside a web page, so it is type-checked against the DOM.
/// <reference lib="dom" />

/**
 * Reading a search result page. The extractor below runs INSIDE the page, in
 * an isolated JavaScript world (the page's own scripts cannot see or replace
 * it). It is a fixed function plus a fixed, browser-owned configuration:
 * nothing from the page or the user is ever turned into code. What it returns
 * comes from the page, so the main process treats it as untrusted
 * (see compare.ts: zod validation, length limits, URL clean-up).
 */

export interface ExtractConfig {
  /** Path prefix of the engine's "are you a robot?" page, if it has one. */
  captchaPathPrefix: string | null
  /** One element per result entry, in page order. */
  itemSelector: string
  /** The result link inside the item; null when the item itself is the link. */
  linkSelector: string | null
  /** The title inside the link; null to use the link's own text. */
  titleSelector: string | null
  /** The item (or a container around it) is sponsored. */
  adSelector: string
  /** A descendant of the item that marks it as sponsored, if the engine uses one. */
  adMarkerSelector: string | null
  maxItems: number
  maxResources: number
}

/**
 * DuckDuckGo, measured on the live page 2026-11-12: every web result is an
 * `li[data-layout="organic"]` with an `a[data-testid="result-title-a"]` title
 * link. Sponsored entries: `data-layout="ad"` / an ad badge (not seen in the
 * measured search; unverified). Shopping carousels are ignored.
 */
export const DUCKDUCKGO_EXTRACT: ExtractConfig = {
  captchaPathPrefix: null,
  itemSelector: 'li[data-layout="organic"], li[data-layout="ad"]',
  linkSelector: 'a[data-testid="result-title-a"]',
  titleSelector: null,
  adSelector: '[data-layout="ad"]',
  adMarkerSelector: '[data-testid="ad-badge"]',
  maxItems: 50,
  maxResources: 500
}

/**
 * Google: long-standing structure (results are links containing an h3 inside
 * #search; ads live in #tads / #tadsb / #bottomads). NOT verified on the live
 * page yet: automated test browsers get Google's CAPTCHA page. The report says
 * "unreadable" when nothing is recognised instead of guessing.
 */
export const GOOGLE_EXTRACT: ExtractConfig = {
  captchaPathPrefix: '/sorry/',
  itemSelector: [
    '#search a:has(h3)',
    '#tads a:has([role="heading"])',
    '#tadsb a:has([role="heading"])',
    '#bottomads a:has([role="heading"])'
  ].join(', '),
  linkSelector: null,
  titleSelector: 'h3, [role="heading"]',
  adSelector: '#tads, #tadsb, #bottomads, [data-text-ad]',
  adMarkerSelector: null,
  maxItems: 50,
  maxResources: 500
}

/** What the extractor hands back (before validation). */
export interface RawExtraction {
  captcha: boolean
  results: { href: string; title: string; sponsored: boolean }[]
  timing: { firstPaint: number | null; domReady: number | null; load: number | null }
  resources: string[]
}

/**
 * Runs in the page. Must stay self-contained (it is sent as source text):
 * no imports, no outside variables, only standard DOM APIs.
 */
export function extractInPage(config: ExtractConfig): RawExtraction {
  const captcha =
    config.captchaPathPrefix !== null && location.pathname.startsWith(config.captchaPathPrefix)
  const results: RawExtraction['results'] = []
  if (!captcha) {
    const items = Array.from(document.querySelectorAll(config.itemSelector)).slice(
      0,
      config.maxItems
    )
    for (const item of items) {
      const link = config.linkSelector ? item.querySelector(config.linkSelector) : item
      if (!(link instanceof HTMLAnchorElement) || link.href === '') continue
      const titleElement = config.titleSelector ? link.querySelector(config.titleSelector) : link
      const title = (titleElement?.textContent ?? '').replace(/\s+/g, ' ').trim()
      if (title === '') continue
      const sponsored =
        item.closest(config.adSelector) !== null ||
        (config.adMarkerSelector !== null && item.querySelector(config.adMarkerSelector) !== null)
      results.push({ href: link.href.slice(0, 2048), title: title.slice(0, 300), sponsored })
    }
  }
  const navigation = performance.getEntriesByType('navigation')[0] as
    PerformanceNavigationTiming | undefined
  const paint = performance.getEntriesByName('first-contentful-paint')[0]
  const positive = (value: number | undefined): number | null =>
    value !== undefined && value > 0 ? Math.round(value) : null
  return {
    captcha,
    results,
    timing: {
      firstPaint: positive(paint?.startTime),
      domReady: positive(navigation?.domContentLoadedEventEnd),
      load: positive(navigation?.loadEventEnd)
    },
    resources: performance
      .getEntriesByType('resource')
      .slice(0, config.maxResources)
      .map((entry) => entry.name.slice(0, 2048))
  }
}

/** The script sent to the page: the fixed extractor called with a fixed config. */
export function extractionScript(config: ExtractConfig): string {
  return `(${extractInPage.toString()})(${JSON.stringify(config)})`
}
