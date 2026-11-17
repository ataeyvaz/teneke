/**
 * Dark mode for websites (like the Dark Reader extension's "filter" mode):
 * one user stylesheet turns the page's colours around and turns pictures and
 * videos back, so they keep their real colours. Pages that are dark already
 * are left alone (checked after the page is built).
 *
 * Only CSS is added to pages. The darkness check reads two colours in an
 * isolated world (Chromium keeps it apart from the page's scripts; it has no
 * extra powers) and its answer is treated as untrusted data.
 */
import type { WebContents } from 'electron'
import { isCoveredBy, siteKey } from '../blocker/AdBlocker'
import { MAX_DARK_PAGE_SITES, type DarkPagesSetting } from '@shared/settings'

/**
 * - The plain (not !important) white background is for pages without one of
 *   their own: Chromium does not filter the empty canvas behind such a page,
 *   so it would stay white. Any background the page sets wins over it.
 * - invert(0.92): a soft black instead of pure black (easier on the eyes).
 * - Media are turned back; <picture> is left out (its <img> is turned back).
 */
export const DARK_PAGE_CSS = `html { background-color: #fff; }
html { filter: invert(0.92) hue-rotate(180deg) !important; }
img, video, canvas, embed, object, iframe, svg image {
  filter: invert(1) hue-rotate(180deg) !important;
}`

/** Isolated world of the darkness check (others: 1_000_001-1_000_004, 1001). */
export const DARK_PAGES_WORLD_ID = 1_000_005

/**
 * Whether the page is dark already: light body text, else a dark body or
 * root background. Returns true / false (the page cannot change this code).
 */
export const PAGE_IS_DARK = `(() => {
  const rgb = (value) => {
    const m = /rgba?\\(([^)]+)\\)/.exec(value || '')
    if (!m) return null
    const p = m[1].split(/[\\s,/]+/).filter(Boolean).map(Number)
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }
  }
  const lum = (c) => (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255
  const body = document.body
  if (body) {
    const text = rgb(getComputedStyle(body).color)
    if (text && text.a > 0.5 && lum(text) > 0.6) return true
  }
  for (const element of [body, document.documentElement]) {
    if (!element) continue
    const bg = rgb(getComputedStyle(element).backgroundColor)
    if (bg && bg.a > 0.5) return lum(bg) < 0.4
  }
  return false
})()`

/**
 * Whether a site's pages are made dark: the user's choice for the site
 * ("never" wins), else the general switch.
 */
export function isDarkFor(setting: DarkPagesSetting, hostname: string): boolean {
  if (isCoveredBy(hostname, setting.lightSites)) return false
  if (isCoveredBy(hostname, setting.darkSites)) return true
  return setting.enabled
}

/**
 * The setting after the user chose dark (or not) for the site of `hostname`
 * (right-click menu). Entries that cover the host are replaced; the lists
 * keep the newest MAX_DARK_PAGE_SITES names.
 */
export function withSiteDark(
  setting: DarkPagesSetting,
  hostname: string,
  dark: boolean
): DarkPagesSetting {
  const others = (sites: readonly string[]): string[] =>
    sites.filter((site) => !isCoveredBy(hostname, [site]))
  const key = siteKey(hostname)
  const add = (sites: readonly string[]): string[] =>
    [...others(sites), key].slice(-MAX_DARK_PAGE_SITES)
  return {
    enabled: setting.enabled,
    darkSites: dark ? add(setting.darkSites) : others(setting.darkSites),
    lightSites: dark ? others(setting.lightSites) : add(setting.lightSites)
  }
}

/** Host of a web page address (http/https only), else null. */
export function webHostOf(pageUrl: string): string | null {
  try {
    const url = new URL(pageUrl)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.hostname : null
  } catch {
    return null
  }
}

type DarkContents = Pick<
  WebContents,
  | 'id'
  | 'isDestroyed'
  | 'getURL'
  | 'insertCSS'
  | 'removeInsertedCSS'
  | 'executeJavaScriptInIsolatedWorld'
  | 'on'
  | 'once'
>

interface PageState {
  /** Key of the inserted stylesheet (a promise while it is being inserted). */
  css: Promise<string | null> | null
  /** The page turned out to be dark by itself: never darken it again. */
  nativelyDark: boolean
}

export class DarkPages {
  private readonly pages = new Map<number, PageState>()

  /** `isDarkFor(url)`: whether this page should be dark now (settings). */
  constructor(private readonly isDarkFor: (pageUrl: string) => boolean) {}

  attach(contents: DarkContents): void {
    const id = contents.id
    // A new document: earlier CSS is gone with the old one. The style goes in
    // as soon as the page is committed, before it is drawn (no white flash).
    contents.on('did-navigate', () => {
      this.pages.set(id, { css: null, nativelyDark: false })
      this.update(contents)
    })
    contents.on('dom-ready', () => {
      void this.check(contents)
    })
    // Some pages set their colours from scripts, later.
    contents.on('did-finish-load', () => {
      void this.check(contents)
    })
    contents.once('destroyed', () => {
      this.pages.delete(id)
    })
  }

  /** Applies or removes the style after a settings change (no reload). */
  update(contents: DarkContents): void {
    if (contents.isDestroyed()) return
    const state = this.pages.get(contents.id)
    if (!state) return
    const want = !state.nativelyDark && this.isDarkFor(contents.getURL())
    if (want && state.css === null) {
      state.css = contents
        .insertCSS(DARK_PAGE_CSS, { cssOrigin: 'user' })
        .catch((error: unknown) => {
          console.warn('[dark-pages] Could not add the dark style:', error)
          return null
        })
    } else if (!want && state.css !== null) {
      const pending = state.css
      state.css = null
      void this.remove(contents, pending)
    }
  }

  /** Whether the dark style is on this page (for tests and the menu). */
  isApplied(contentsId: number): boolean {
    const state = this.pages.get(contentsId)
    return state !== undefined && state.css !== null
  }

  private async check(contents: DarkContents): Promise<void> {
    const state = this.pages.get(contents.id)
    if (!state || state.css === null || contents.isDestroyed()) return
    const pageUrl = contents.getURL()
    let raw: unknown
    try {
      raw = await contents.executeJavaScriptInIsolatedWorld(DARK_PAGES_WORLD_ID, [
        { code: PAGE_IS_DARK }
      ])
    } catch (error) {
      console.warn('[dark-pages] Darkness check failed:', error)
      return
    }
    // The answer is data from the page's process: only `true` counts.
    if (raw !== true || contents.isDestroyed() || contents.getURL() !== pageUrl) return
    if (this.pages.get(contents.id) !== state) return
    state.nativelyDark = true
    this.update(contents)
  }

  private async remove(contents: DarkContents, pending: Promise<string | null>): Promise<void> {
    const key = await pending
    if (key === null || contents.isDestroyed()) return
    try {
      await contents.removeInsertedCSS(key)
    } catch (error) {
      console.warn('[dark-pages] Could not remove the dark style:', error)
    }
  }
}
