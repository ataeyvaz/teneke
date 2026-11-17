import { describe, expect, it, vi } from 'vitest'
import {
  DARK_PAGE_CSS,
  DARK_PAGES_WORLD_ID,
  DarkPages,
  isDarkFor,
  webHostOf,
  withSiteDark
} from '../../src/main/tabs/dark-pages'
import { MAX_DARK_PAGE_SITES, type DarkPagesSetting } from '../../src/shared/settings'
import { SETTING_SCHEMAS } from '../../src/main/settings/settings-schema'

const off: DarkPagesSetting = { enabled: false, darkSites: [], lightSites: [] }
const on: DarkPagesSetting = { ...off, enabled: true }

describe('isDarkFor', () => {
  it('follows the general switch', () => {
    expect(isDarkFor(off, 'example.com')).toBe(false)
    expect(isDarkFor(on, 'example.com')).toBe(true)
  })

  it('a site choice wins over the switch and covers subdomains', () => {
    expect(isDarkFor({ ...off, darkSites: ['news.com'] }, 'm.news.com')).toBe(true)
    expect(isDarkFor({ ...on, lightSites: ['news.com'] }, 'www.news.com')).toBe(false)
  })

  it('"never" wins when both lists cover a page', () => {
    expect(isDarkFor({ ...on, darkSites: ['a.com'], lightSites: ['a.com'] }, 'a.com')).toBe(false)
  })
})

describe('withSiteDark', () => {
  it('moves the site from one list to the other', () => {
    const dark = withSiteDark(off, 'www.Example.com', true)
    expect(dark).toEqual({ enabled: false, darkSites: ['example.com'], lightSites: [] })
    expect(withSiteDark(dark, 'example.com', false)).toEqual({
      enabled: false,
      darkSites: [],
      lightSites: ['example.com']
    })
  })

  it('replaces entries that cover the host (no duplicates)', () => {
    const setting = { ...on, lightSites: ['news.com'] }
    expect(withSiteDark(setting, 'm.news.com', true)).toEqual({
      enabled: true,
      darkSites: ['m.news.com'],
      lightSites: []
    })
    expect(withSiteDark(withSiteDark(off, 'a.com', true), 'a.com', true).darkSites).toEqual([
      'a.com'
    ])
  })

  it('keeps the newest names within the limit, valid for the settings schema', () => {
    const full = {
      ...off,
      darkSites: Array.from({ length: MAX_DARK_PAGE_SITES }, (_, i) => `s${String(i)}.com`)
    }
    const next = withSiteDark(full, 'new.com', true)
    expect(next.darkSites).toHaveLength(MAX_DARK_PAGE_SITES)
    expect(next.darkSites.at(-1)).toBe('new.com')
    expect(next.darkSites[0]).toBe('s1.com')
    expect(SETTING_SCHEMAS.darkPages.safeParse(next).success).toBe(true)
  })
})

describe('settings schema', () => {
  it('refuses addresses, duplicates and missing lists', () => {
    const schema = SETTING_SCHEMAS.darkPages
    expect(schema.safeParse({ ...off, darkSites: ['https://a.com/'] }).success).toBe(false)
    expect(schema.safeParse({ ...off, lightSites: ['a.com', 'a.com'] }).success).toBe(false)
    expect(schema.safeParse({ enabled: true }).success).toBe(false)
    expect(schema.safeParse(off).success).toBe(true)
  })
})

describe('webHostOf', () => {
  it('only for web pages', () => {
    expect(webHostOf('https://a.com/x')).toBe('a.com')
    expect(webHostOf('http://127.0.0.1:8080/')).toBe('127.0.0.1')
    expect(webHostOf('app://ui/index.html')).toBeNull()
    expect(webHostOf('file:///C:/x.html')).toBeNull()
    expect(webHostOf('not a url')).toBeNull()
  })
})

describe('DARK_PAGE_CSS', () => {
  it('turns the page around and pictures back, with no remote loads', () => {
    expect(DARK_PAGE_CSS).toContain('html { filter: invert(')
    expect(DARK_PAGE_CSS).toMatch(/img, video, canvas[^{]*\{\s*filter: invert\(1\)/)
    expect(DARK_PAGE_CSS).not.toMatch(/url\(|@import|expression/i)
  })
})

type Handler = () => void

function fakeContents(url = 'https://a.com/') {
  const handlers = new Map<string, Handler[]>()
  const contents = {
    id: 7,
    url,
    destroyed: false,
    isDarkAnswer: false as unknown,
    isDestroyed: () => contents.destroyed,
    getURL: () => contents.url,
    insertCSS: vi.fn(() => Promise.resolve('key-1')),
    removeInsertedCSS: vi.fn(() => Promise.resolve()),
    executeJavaScriptInIsolatedWorld: vi.fn(() => Promise.resolve(contents.isDarkAnswer)),
    on: (event: string, handler: Handler) => {
      handlers.set(event, [...(handlers.get(event) ?? []), handler])
      return contents
    },
    once: (event: string, handler: Handler) => contents.on(event, handler),
    emit: (event: string) => {
      for (const handler of handlers.get(event) ?? []) handler()
    }
  }
  return contents
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

describe('DarkPages', () => {
  it('adds the style when a page commits, removes it when switched off (no reload)', async () => {
    let dark = true
    const pages = new DarkPages(() => dark)
    const contents = fakeContents()
    pages.attach(contents as never)
    contents.emit('did-navigate')
    expect(contents.insertCSS).toHaveBeenCalledWith(DARK_PAGE_CSS, { cssOrigin: 'user' })
    expect(pages.isApplied(7)).toBe(true)
    dark = false
    pages.update(contents as never)
    await flush()
    expect(contents.removeInsertedCSS).toHaveBeenCalledWith('key-1')
    expect(pages.isApplied(7)).toBe(false)
  })

  it('does nothing when the page should not be dark', () => {
    const pages = new DarkPages(() => false)
    const contents = fakeContents()
    pages.attach(contents as never)
    contents.emit('did-navigate')
    expect(contents.insertCSS).not.toHaveBeenCalled()
  })

  it('takes the style off a page that is dark by itself, and keeps it off', async () => {
    const pages = new DarkPages(() => true)
    const contents = fakeContents()
    contents.isDarkAnswer = true
    pages.attach(contents as never)
    contents.emit('did-navigate')
    contents.emit('dom-ready')
    await flush()
    expect(contents.executeJavaScriptInIsolatedWorld).toHaveBeenCalledWith(DARK_PAGES_WORLD_ID, [
      { code: expect.any(String) as string }
    ])
    expect(contents.removeInsertedCSS).toHaveBeenCalledWith('key-1')
    pages.update(contents as never)
    expect(contents.insertCSS).toHaveBeenCalledOnce()
  })

  it('only a real true from the page counts as "dark already"', async () => {
    const pages = new DarkPages(() => true)
    const contents = fakeContents()
    contents.isDarkAnswer = 'true'
    pages.attach(contents as never)
    contents.emit('did-navigate')
    contents.emit('dom-ready')
    await flush()
    expect(contents.removeInsertedCSS).not.toHaveBeenCalled()
    expect(pages.isApplied(7)).toBe(true)
  })

  it('a new page starts fresh: an earlier "dark already" does not carry over', async () => {
    const pages = new DarkPages(() => true)
    const contents = fakeContents()
    contents.isDarkAnswer = true
    pages.attach(contents as never)
    contents.emit('did-navigate')
    contents.emit('dom-ready')
    await flush()
    contents.url = 'https://b.com/'
    contents.emit('did-navigate')
    expect(contents.insertCSS).toHaveBeenCalledTimes(2)
  })
})
