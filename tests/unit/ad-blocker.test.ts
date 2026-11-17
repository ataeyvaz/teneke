import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FiltersEngine } from '@ghostery/adblocker'
import type { OnBeforeRequestListenerDetails, OnHeadersReceivedListenerDetails } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildContextMenu } from '../../src/main/app/context-menu'
import {
  AdBlocker,
  isCoveredBy,
  LIST_MAX_AGE_MS,
  pageNamesOf,
  safeHidingCss,
  siteKey,
  withSiteBlocking
} from '../../src/main/blocker/AdBlocker'
import { parseSetting } from '../../src/main/settings/settings-schema'

const FILTERS = [
  '||ads.example^',
  '||tracker.example^$third-party',
  '##.ad-banner',
  'news.com##.promo-box',
  "||strict.com^$csp=script-src 'none'"
].join('\n')

function request(
  url: string,
  resourceType: string,
  pageUrl: string
): OnBeforeRequestListenerDetails {
  return {
    id: 1,
    url,
    method: 'GET',
    resourceType,
    referrer: pageUrl,
    timestamp: 0,
    uploadData: []
  } as unknown as OnBeforeRequestListenerDetails
}

let enabled: boolean
let allowed: string[]

function blocker(): AdBlocker {
  return AdBlocker.fromFilters(FILTERS, {
    isEnabled: () => enabled,
    isAllowedSite: (host) => isCoveredBy(host, allowed)
  })
}

beforeEach(() => {
  enabled = true
  allowed = []
})

describe('AdBlocker', () => {
  it('cancels ad and tracker requests of a page', () => {
    const b = blocker()
    expect(b.rule(request('https://ads.example/banner.js', 'script', 'https://news.com/'))).toEqual(
      { cancel: true }
    )
    expect(
      b.rule(request('https://tracker.example/pixel.gif', 'image', 'https://news.com/a'))
    ).toEqual({ cancel: true })
    expect(b.rule(request('https://news.com/app.js', 'script', 'https://news.com/'))).toBeNull()
  })

  it('respects first / third party rules', () => {
    // tracker.example on its own site is first party: allowed.
    expect(
      blocker().rule(request('https://tracker.example/x.js', 'script', 'https://tracker.example/'))
    ).toBeNull()
  })

  it('never blocks the page itself', () => {
    expect(blocker().rule(request('https://ads.example/', 'mainFrame', ''))).toBeNull()
  })

  it('does nothing while switched off, or on sites the user excepted', () => {
    const b = blocker()
    enabled = false
    expect(b.rule(request('https://ads.example/x.js', 'script', 'https://news.com/'))).toBeNull()
    enabled = true
    allowed = ['news.com']
    expect(
      b.rule(request('https://ads.example/x.js', 'script', 'https://www.news.com/'))
    ).toBeNull()
    expect(b.rule(request('https://ads.example/x.js', 'script', 'https://m.news.com/'))).toBeNull()
    expect(b.rule(request('https://ads.example/x.js', 'script', 'https://other.com/'))).toEqual({
      cancel: true
    })
  })

  it('hides ad elements with CSS only (general and site-specific rules)', () => {
    const b = blocker()
    const dom = { classes: ['ad-banner', 'content'], ids: [] }
    const css = b.cosmeticCss('https://news.com/article', dom) ?? ''
    expect(css).toContain('.ad-banner')
    expect(css).toContain('.promo-box')
    // General rules only for names that occur on the page.
    expect(
      b.cosmeticCss('https://other.com/', { classes: ['content'], ids: [] }) ?? ''
    ).not.toContain('.ad-banner')
    expect(b.cosmeticCss('https://other.com/', dom) ?? '').not.toContain('.promo-box')
    allowed = ['news.com']
    expect(b.cosmeticCss('https://news.com/article', dom)).toBeNull()
    expect(b.cosmeticCss('about:blank', dom)).toBeNull()
  })

  it('drops hiding rules that would load anything, keeps the others', () => {
    expect(
      safeHidingCss(
        '.ad { display: none !important; }\n.x { background: url(https://evil.example/leak) }\n@import "x";}.y{display:none}'
      )
    ).toBe('.ad { display: none !important; }.y{display:none}')
    expect(safeHidingCss('.a { background: URL ( x ) }')).toBe('')
  })

  it('treats the page names as untrusted data', () => {
    expect(pageNamesOf(null)).toEqual({ classes: [], ids: [] })
    expect(pageNamesOf('x')).toEqual({ classes: [], ids: [] })
    expect(pageNamesOf({ classes: ['a', 1, '', 'b'.repeat(201), { x: 1 }], ids: 'nope' })).toEqual({
      classes: ['a'],
      ids: []
    })
    expect(
      pageNamesOf({ classes: Array.from({ length: 5000 }, (_, i) => `c${String(i)}`) }).classes
    ).toHaveLength(4000)
  })

  it('adds filter-list Content-Security-Policy to matching pages', () => {
    const b = blocker()
    const details = {
      url: 'https://strict.com/',
      resourceType: 'mainFrame'
    } as unknown as OnHeadersReceivedListenerDetails
    const result = b.headersRule(details, { 'content-security-policy': ["img-src 'self'"] })
    expect(result?.responseHeaders?.['Content-Security-Policy']).toEqual([
      "img-src 'self'",
      "script-src 'none'"
    ])
    expect(
      b.headersRule({ ...details, url: 'https://news.com/' }, { 'content-type': ['text/html'] })
    ).toBeNull()
  })

  it('blocks nothing before the lists are loaded', () => {
    const b = new AdBlocker({
      isEnabled: () => true,
      isAllowedSite: () => false,
      cachePath: '',
      fetch: () => Promise.reject(new Error('offline'))
    })
    expect(b.isReady).toBe(false)
    expect(b.rule(request('https://ads.example/x.js', 'script', 'https://news.com/'))).toBeNull()
  })
})

describe('filter list cache', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'teneke-lists-'))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  const options = (cachePath: string, fetch: () => Promise<Response>) => ({
    isEnabled: () => true,
    isAllowedSite: () => false,
    cachePath,
    fetch
  })

  it('uses a fresh cache without downloading', async () => {
    const path = join(dir, 'lists.bin')
    writeFileSync(path, FiltersEngine.parse(FILTERS).serialize())
    const fetch = vi.fn(() => Promise.reject(new Error('should not download')))
    const b = new AdBlocker(options(path, fetch))
    await b.load()
    expect(b.isReady).toBe(true)
    expect(fetch).not.toHaveBeenCalled()
    expect(b.rule(request('https://ads.example/x.js', 'script', 'https://news.com/'))).toEqual({
      cancel: true
    })
  })

  it('an old cache is used at once and refreshed later; offline it is kept', async () => {
    const path = join(dir, 'lists.bin')
    writeFileSync(path, FiltersEngine.parse(FILTERS).serialize())
    const old = (Date.now() - LIST_MAX_AGE_MS - 60_000) / 1000
    utimesSync(path, old, old)
    const fetch = vi.fn(() => Promise.reject(new Error('offline')))
    const b = new AdBlocker({ ...options(path, fetch), refreshDelayMs: 5 })
    await b.load()
    expect(b.isReady).toBe(true)
    expect(fetch).not.toHaveBeenCalled() // not during startup
    await vi.waitFor(() => {
      expect(fetch).toHaveBeenCalled()
    })
    expect(b.rule(request('https://ads.example/x.js', 'script', 'https://news.com/'))).toEqual({
      cancel: true
    })
  })

  it('downloaded lists replace the old ones and are kept on disk', async () => {
    const path = join(dir, 'lists.bin')
    const fetch = vi.fn(() => Promise.resolve(new Response('||fresh-ads.example^')))
    const parsed: string[] = []
    const b = new AdBlocker({
      ...options(path, fetch),
      parseLists: (text) => {
        parsed.push(text)
        return Promise.resolve(FiltersEngine.parse(text).serialize())
      }
    })
    await b.load()
    expect(b.isReady).toBe(true)
    expect(parsed).toHaveLength(1) // parsed through the given parser (a worker in the app)
    expect(
      b.rule(request('https://fresh-ads.example/x.js', 'script', 'https://news.com/'))
    ).toEqual({ cancel: true })
    expect(FiltersEngine.deserialize(new Uint8Array(readFileSync(path)))).toBeTruthy()
  })

  it('a damaged cache and no network: starts without blocking, no crash', async () => {
    const path = join(dir, 'lists.bin')
    writeFileSync(path, 'not an engine')
    const b = new AdBlocker(options(path, () => Promise.reject(new Error('offline'))))
    await b.load()
    expect(b.isReady).toBe(false)
  })

  it('a test list replaces downloading', async () => {
    const b = new AdBlocker({
      ...options(join(dir, 'x.bin'), () => Promise.reject(new Error('no'))),
      testFilters: '||ads.example^'
    })
    await b.load()
    expect(b.isReady).toBe(true)
  })
})

describe('site exceptions', () => {
  it('siteKey drops www. and upper case', () => {
    expect(siteKey('WWW.News.com')).toBe('news.com')
    expect(siteKey('m.news.com')).toBe('m.news.com')
  })

  it('an exception covers subdomains but not look-alikes', () => {
    expect(isCoveredBy('news.com', ['news.com'])).toBe(true)
    expect(isCoveredBy('www.news.com', ['news.com'])).toBe(true)
    expect(isCoveredBy('a.b.news.com', ['news.com'])).toBe(true)
    expect(isCoveredBy('fakenews.com', ['news.com'])).toBe(false)
    expect(isCoveredBy('news.com.evil.net', ['news.com'])).toBe(false)
  })

  it('turning the blocker off / on for a site edits the list', () => {
    expect(withSiteBlocking([], 'www.news.com', false)).toEqual(['news.com'])
    expect(withSiteBlocking(['news.com', 'a.org'], 'm.news.com', true)).toEqual(['a.org'])
    expect(withSiteBlocking(['news.com'], 'news.com', false)).toEqual(['news.com'])
  })

  it('the setting accepts site names only', () => {
    const ok = (allowedSites: unknown[]): boolean =>
      parseSetting('adBlocker', { enabled: true, allowedSites }).ok
    expect(ok(['news.com', 'xn--bcher-kva.de', '127.0.0.1'])).toBe(true)
    expect(ok(['News.com'])).toBe(false)
    expect(ok(['https://news.com'])).toBe(false)
    expect(ok(['news.com/path'])).toBe(false)
    expect(ok(['news.com', 'news.com'])).toBe(false)
    expect(ok([''])).toBe(false)
    expect(parseSetting('adBlocker', { enabled: 'yes', allowedSites: [] }).ok).toBe(false)
  })
})

describe('right-click menu', () => {
  const base = {
    isEditable: false,
    selectionText: '',
    linkURL: '',
    srcURL: '',
    mediaType: 'none',
    misspelledWord: '',
    dictionarySuggestions: [],
    editFlags: { canCut: false, canCopy: false, canPaste: false, canSelectAll: false }
  }
  const actions = {
    canGoBack: false,
    canGoForward: false,
    goBack: vi.fn(),
    goForward: vi.fn(),
    reload: vi.fn(),
    copyText: vi.fn(),
    saveImage: vi.fn()
  }
  const labels = (blocked: boolean): (string | undefined)[] =>
    buildContextMenu(base, { ...actions, siteAdBlock: { blocked, toggle: vi.fn() } }).map(
      (item) => item.label
    )

  it('offers to turn the blocker off or on for the site', () => {
    expect(labels(true)).toContain('Bu sitede reklam engelleyiciyi kapat')
    expect(labels(false)).toContain('Bu sitede reklam engelleyiciyi aç')
    expect(buildContextMenu(base, actions).map((i) => i.label)).toEqual(['Geri', 'İleri', 'Yenile'])
  })
})
