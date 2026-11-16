import { readFile, stat, writeFile } from 'node:fs/promises'
import { adsAndTrackingLists, fetchLists, FiltersEngine, Request } from '@ghostery/adblocker'
import type {
  OnBeforeRequestListenerDetails,
  OnHeadersReceivedListenerDetails,
  WebContents
} from 'electron'
import type { BeforeRequestDecision, HeadersDecision } from '../sessions/request-pipeline'

/**
 * Ad and tracker blocker (Ghostery's filter engine, EasyList / EasyPrivacy
 * based lists). Deliberately NOT @ghostery/adblocker-electron: that package
 * injects a preload script into websites and installs its own webRequest
 * listeners (which would replace ours). CLAUDE.md section 5 forbids preloads
 * in web content, so here:
 *  - network blocking runs as a RequestPipeline rule (no page script),
 *  - element hiding is CSS only, inserted by the main process
 *    (webContents.insertCSS); filter-list scripts ("scriptlets") are never run.
 *
 * The lists are downloaded through the cookieless services session and kept
 * in the profile; refreshed when older than a week. Without lists (first
 * start offline) nothing is blocked until they arrive.
 */

/** Electron resource types → the webRequest types the filter engine expects. */
const REQUEST_TYPES: Record<string, string> = {
  mainFrame: 'main_frame',
  subFrame: 'sub_frame',
  stylesheet: 'stylesheet',
  script: 'script',
  image: 'image',
  font: 'font',
  object: 'object',
  xhr: 'xmlhttprequest',
  ping: 'ping',
  cspReport: 'csp_report',
  media: 'media',
  webSocket: 'websocket',
  other: 'other'
}

export const LIST_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

/** Environment variable with a local filter list file (e2e tests, offline). */
export const FILTERS_TEST_ENV = 'TENEKE_E2E_FILTERS'

export type Fetch = (url: string) => Promise<Response>

/** Class and id names found on a page. */
export interface PageNames {
  classes: string[]
  ids: string[]
}

/** Our own isolated world for reading class names (never the page's world 0). */
const ISOLATED_WORLD_ID = 1_000_001
const MAX_NAMES = 4000
const MAX_NAME_LENGTH = 200

/** Runs in the isolated world: lists class and id names, nothing else. */
const COLLECT_PAGE_NAMES = `(() => {
  const classes = new Set(), ids = new Set()
  for (const el of document.querySelectorAll('[class],[id]')) {
    if (classes.size + ids.size >= ${String(MAX_NAMES)}) break
    for (const name of el.classList) classes.add(name)
    if (el.id) ids.add(el.id)
  }
  return { classes: [...classes], ids: [...ids] }
})()`

/** CSS features that load or run something; element hiding needs none of them. */
const UNSAFE_CSS = /url\s*\(|@import|expression\s*\(|image-set\s*\(|-moz-binding|behavior\s*:/i

/**
 * Hiding rules never need to load anything. Lists come from a third party:
 * a rule whose CSS could make the page fetch an address is dropped (the
 * other rules stay), so a bad list entry cannot track or break pages.
 */
export function safeHidingCss(css: string): string {
  const rules = css.split('}').filter((rule) => rule.trim() !== '')
  const safe = rules.filter((rule) => !UNSAFE_CSS.test(rule))
  if (safe.length < rules.length) {
    console.warn(`[blocker] Dropped ${String(rules.length - safe.length)} unsafe hiding rule(s)`)
  }
  return safe.map((rule) => `${rule}}`).join('')
}

/** Untrusted answer from the page → bounded lists of plain names. */
export function pageNamesOf(raw: unknown): PageNames {
  const list = (value: unknown): string[] =>
    Array.isArray(value)
      ? value
          .filter(
            (v): v is string => typeof v === 'string' && v !== '' && v.length <= MAX_NAME_LENGTH
          )
          .slice(0, MAX_NAMES)
      : []
  if (typeof raw !== 'object' || raw === null) return { classes: [], ids: [] }
  const { classes, ids } = raw as { classes?: unknown; ids?: unknown }
  return { classes: list(classes), ids: list(ids) }
}

export interface AdBlockerOptions {
  /** The setting: blocking on or off. */
  isEnabled: () => boolean
  /** The user turned blocking off for this site (by host name). */
  isAllowedSite: (hostname: string) => boolean
  /** Where the downloaded lists are kept (profile folder). */
  cachePath: string
  /** Download function (cookieless session). */
  fetch: Fetch
  /** e2e: filter list text used instead of downloading. */
  testFilters?: string | null
  now?: () => number
  /**
   * Turns list text into a serialized engine. The app passes a worker thread
   * (parsing takes 1-2 s of CPU); the default parses in place (tests).
   */
  parseLists?: (text: string) => Promise<Uint8Array>
  /** An outdated list is used at once and refreshed this much later (ms). */
  refreshDelayMs?: number
  /** A request of the page in web contents `contentsId` was cancelled (privacy dashboard). */
  onBlocked?: (contentsId: number, url: string) => void
}

const DEFAULT_REFRESH_DELAY_MS = 60_000

const parseInPlace = (text: string): Promise<Uint8Array> =>
  Promise.resolve(FiltersEngine.parse(text).serialize())

/** Host name of an address, or null. */
export function hostnameOf(raw: string): string | null {
  try {
    const url = new URL(raw)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.hostname : null
  } catch {
    return null
  }
}

/** "www.example.com" → "example.com": the name stored for a site exception. */
export function siteKey(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, '')
}

/** An exception for "example.com" covers its subdomains too. */
export function isCoveredBy(hostname: string, sites: readonly string[]): boolean {
  const host = siteKey(hostname)
  return sites.some((site) => host === site || host.endsWith(`.${site}`))
}

/**
 * The exception list after turning blocking on (`block`) or off for the
 * site of `hostname`: off adds "example.com"; on removes every entry that
 * covers the host (so "m.news.com" is blocked again even if "news.com" was
 * the exception).
 */
export function withSiteBlocking(
  allowedSites: readonly string[],
  hostname: string,
  block: boolean
): string[] {
  const others = allowedSites.filter((site) => !isCoveredBy(hostname, [site]))
  return block ? others : [...others, siteKey(hostname)]
}

export class AdBlocker {
  private engine: FiltersEngine | null = null
  private readonly now: () => number

  constructor(private readonly options: AdBlockerOptions) {
    this.now = options.now ?? Date.now
  }

  get isReady(): boolean {
    return this.engine !== null
  }

  /** Loads the lists (cache, download or test list). Never throws. */
  async load(): Promise<void> {
    try {
      if (this.options.testFilters != null) {
        this.engine = FiltersEngine.parse(this.options.testFilters)
        return
      }
      this.engine = await this.fromFreshCache()
      if (this.engine !== null) return
      // Outdated lists still block well: use them now, refresh in a while
      // (not during startup). No lists at all: download right away.
      this.engine = await this.fromCache()
      if (this.engine !== null) {
        const timer = setTimeout(() => {
          void this.refresh()
        }, this.options.refreshDelayMs ?? DEFAULT_REFRESH_DELAY_MS)
        timer.unref()
        return
      }
      await this.refresh()
      if (!this.isReady) console.warn('[blocker] No filter lists yet; nothing is blocked')
    } catch (error) {
      console.error('[blocker] Loading the filter lists failed:', error)
    }
  }

  /** Engine for a test (no files, no network). */
  static fromFilters(
    filters: string,
    options: Omit<AdBlockerOptions, 'cachePath' | 'fetch'>
  ): AdBlocker {
    const blocker = new AdBlocker({
      ...options,
      cachePath: '',
      fetch: () => Promise.reject(new Error('offline'))
    })
    blocker.engine = FiltersEngine.parse(filters)
    return blocker
  }

  /** RequestPipeline rule: cancel ads and trackers (never the page itself). */
  readonly rule = (details: OnBeforeRequestListenerDetails): BeforeRequestDecision | null => {
    if (details.resourceType === 'mainFrame') return null
    const pageUrl = pageUrlOf(details)
    const engine = this.engineFor(hostnameOf(pageUrl) ?? '')
    if (engine === null) return null
    const request = this.requestFor(details.url, details.resourceType, pageUrl)
    if (request === null) return null
    if (!engine.match(request).match) return null
    if (details.webContentsId !== undefined)
      this.options.onBlocked?.(details.webContentsId, details.url)
    return { cancel: true }
  }

  /** RequestPipeline header rule: filter-list Content-Security-Policy additions. */
  readonly headersRule = (
    details: OnHeadersReceivedListenerDetails,
    headers: Record<string, string[]>
  ): HeadersDecision | null => {
    if (details.resourceType !== 'mainFrame' && details.resourceType !== 'subFrame') return null
    const request = this.requestFor(details.url, details.resourceType, details.url)
    if (request === null) return null
    const directives = this.engineFor(request.hostname)?.getCSPDirectives(request)
    if (directives === undefined || directives === '') return null
    const name = Object.keys(headers).find((key) => key.toLowerCase() === 'content-security-policy')
    const existing = name === undefined ? [] : (headers[name] ?? [])
    const rest = Object.fromEntries(Object.entries(headers).filter(([key]) => key !== name))
    return { responseHeaders: { ...rest, 'Content-Security-Policy': [...existing, directives] } }
  }

  /**
   * Element-hiding CSS for a page (no scripts), or null. `dom` lists the
   * class and id names found on the page: general rules ("##.ad-banner")
   * are only returned for names that actually occur.
   */
  cosmeticCss(pageUrl: string, dom: PageNames = { classes: [], ids: [] }): string | null {
    const request = this.requestFor(pageUrl, 'mainFrame', pageUrl)
    if (request === null) return null
    const engine = this.engineFor(request.hostname)
    if (!engine) return null
    const { styles } = engine.getCosmeticsFilters({
      url: request.url,
      hostname: request.hostname,
      domain: request.domain,
      classes: dom.classes,
      ids: dom.ids,
      getBaseRules: true,
      getRulesFromHostname: true,
      getRulesFromDOM: dom.classes.length > 0 || dom.ids.length > 0,
      getInjectionRules: false,
      getExtendedRules: false
    })
    const safe = safeHidingCss(styles)
    return safe === '' ? null : safe
  }

  /**
   * Hides ads on every page this web contents loads. The class and id names
   * are read by a few lines in an isolated world (Chromium keeps it apart
   * from the page's own scripts; it has no extra powers); the answer is
   * treated as untrusted data and trimmed by `pageNamesOf`.
   */
  attach(contents: WebContents): void {
    contents.on('dom-ready', () => {
      if (contents.isDestroyed()) return
      const pageUrl = contents.getURL()
      if (this.engineFor(hostnameOf(pageUrl) ?? '') === null) return
      contents
        .executeJavaScriptInIsolatedWorld(ISOLATED_WORLD_ID, [{ code: COLLECT_PAGE_NAMES }])
        .then((raw: unknown) => {
          if (contents.isDestroyed() || contents.getURL() !== pageUrl) return
          const css = this.cosmeticCss(pageUrl, pageNamesOf(raw))
          if (css === null) return
          return contents.insertCSS(css, { cssOrigin: 'user' })
        })
        .catch((error: unknown) => {
          console.warn('[blocker] Element hiding failed:', error)
        })
    })
  }

  /** The engine, unless blocking is off in general or for this site. */
  private engineFor(siteHostname: string): FiltersEngine | null {
    if (!this.options.isEnabled() || this.engine === null) return null
    if (siteHostname !== '' && this.options.isAllowedSite(siteHostname)) return null
    return this.engine
  }

  private requestFor(url: string, resourceType: string, sourceUrl: string): Request | null {
    if (hostnameOf(url) === null) return null
    return Request.fromRawDetails({
      url,
      sourceUrl,
      type: (REQUEST_TYPES[resourceType] ?? 'other') as never
    })
  }

  private async fromFreshCache(): Promise<FiltersEngine | null> {
    try {
      const info = await stat(this.options.cachePath)
      if (this.now() - info.mtimeMs > LIST_MAX_AGE_MS) return null
    } catch {
      return null
    }
    return this.fromCache()
  }

  private async fromCache(): Promise<FiltersEngine | null> {
    try {
      return FiltersEngine.deserialize(new Uint8Array(await readFile(this.options.cachePath)))
    } catch {
      return null // missing, damaged or from another engine version
    }
  }

  /** Downloads fresh lists; the new engine replaces the old one only on success. */
  private async refresh(): Promise<void> {
    try {
      // The lists only: the "resources" file is for redirecting requests,
      // which this blocker never does (it cancels).
      const lists = await fetchLists(this.options.fetch, adsAndTrackingLists)
      const bytes = await (this.options.parseLists ?? parseInPlace)(lists.join('\n'))
      this.engine = FiltersEngine.deserialize(bytes)
      await writeFile(this.options.cachePath, bytes).catch((error: unknown) => {
        console.warn('[blocker] Could not keep the filter lists:', error)
      })
      console.info('[blocker] Filter lists updated')
    } catch (error) {
      console.warn('[blocker] Downloading the filter lists failed; keeping the old ones:', error)
    }
  }
}

/** Address of the page a request belongs to (for "third party" and exceptions). */
function pageUrlOf(details: OnBeforeRequestListenerDetails): string {
  try {
    const top = details.frame?.top?.url
    if (top) return top
  } catch {
    // the frame is already gone
  }
  try {
    const url = details.webContents?.getURL()
    if (url) return url
  } catch {
    // the page is already gone
  }
  return details.referrer
}
