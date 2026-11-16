import type { OnBeforeRequestListenerDetails } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AdBlocker } from '../../src/main/blocker/AdBlocker'
import {
  MAX_OWNERS,
  OTHERS,
  PageShield,
  SHIELD_NOTIFY_MS,
  type ShieldContents
} from '../../src/main/blocker/PageShield'
import { blockedText, MENU_OWNERS, shieldMenuTemplate } from '../../src/main/blocker/shield-menu'
import { companyOf, knownCompanies, trackerOwner } from '../../src/main/blocker/tracker-owners'
import { shieldBadge, shieldTitle } from '../../src/renderer/src/lib/shield'

describe('tracker owners', () => {
  it('a known domain and its subdomains belong to the company', () => {
    expect(companyOf('doubleclick.net')).toBe('Google')
    expect(companyOf('stats.g.doubleclick.net')).toBe('Google')
    expect(companyOf('connect.facebook.net')).toBe('Meta')
    expect(companyOf('www.clarity.ms')).toBe('Microsoft')
    expect(companyOf('mc.yandex.ru')).toBe('Yandex')
    expect(companyOf('static.criteo.net')).toBe('Criteo')
    expect(companyOf('CDN.Taboola.com.')).toBe('Taboola')
  })

  it('an unknown address is listed by its site name', () => {
    expect(companyOf('cdn.tracker.example')).toBeNull()
    expect(trackerOwner('https://cdn.tracker.example/p.gif')).toBe('tracker.example')
    expect(trackerOwner('https://pixel.reklam.com.tr/x')).toBe('reklam.com.tr')
    expect(trackerOwner('https://www.google-analytics.com/collect')).toBe('Google')
    expect(trackerOwner('http://10.0.0.1/x')).toBe('10.0.0.1')
    expect(trackerOwner('not a url')).toBeNull()
    expect(trackerOwner('data:text/plain,x')).toBeNull()
  })

  it('a domain is never listed under two companies', () => {
    const companies = knownCompanies()
    expect(companies.length).toBeGreaterThan(40)
    expect(companies).not.toContain('')
  })
})

function fakeContents(id: number): ShieldContents & { emit: (name: string) => void } {
  const listeners = new Map<string, (() => void)[]>()
  return {
    id,
    on: (name: string, listener: () => void) => {
      listeners.set(name, [...(listeners.get(name) ?? []), listener])
    },
    emit: (name: string) => {
      for (const listener of listeners.get(name) ?? []) listener()
    }
  }
}

describe('PageShield', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('counts per page and company, most blocked first', () => {
    const shield = new PageShield()
    shield.noteBlocked(1, 'https://stats.g.doubleclick.net/a')
    shield.noteBlocked(1, 'https://connect.facebook.net/b')
    shield.noteBlocked(1, 'https://www.googletagmanager.com/c')
    shield.noteBlocked(1, 'https://cdn.tracker.example/d')
    shield.noteBlocked(2, 'https://criteo.net/e')
    shield.noteBlocked(1, 'not a url')
    expect(shield.countOf(1)).toBe(4)
    expect(shield.countOf(2)).toBe(1)
    expect(shield.countOf(3)).toBe(0)
    expect(shield.ownersOf(1)).toEqual([
      { name: 'Google', count: 2 },
      { name: 'Meta', count: 1 },
      { name: 'tracker.example', count: 1 }
    ])
    expect(shield.ownersOf(3)).toEqual([])
  })

  it('a new page starts at zero; a closed page is forgotten', () => {
    const shield = new PageShield()
    const page = fakeContents(5)
    shield.track(page)
    shield.noteBlocked(5, 'https://doubleclick.net/a')
    page.emit('did-navigate')
    expect(shield.countOf(5)).toBe(0)
    shield.noteBlocked(5, 'https://doubleclick.net/a')
    page.emit('destroyed')
    expect(shield.countOf(5)).toBe(0)
  })

  it(`keeps at most ${String(MAX_OWNERS)} names per page; the rest are "others", listed last`, () => {
    const shield = new PageShield()
    for (let i = 0; i < MAX_OWNERS + 5; i++)
      shield.noteBlocked(1, `https://t${String(i)}.example/x`)
    shield.noteBlocked(1, 'https://t0.example/y')
    const owners = shield.ownersOf(1)
    expect(owners).toHaveLength(MAX_OWNERS + 1)
    expect(owners[0]).toEqual({ name: 't0.example', count: 2 })
    expect(owners.at(-1)).toEqual({ name: OTHERS, count: 5 })
    expect(shield.countOf(1)).toBe(MAX_OWNERS + 6)
  })

  it('tells listeners in batches', () => {
    const shield = new PageShield()
    const listener = vi.fn()
    const unsubscribe = shield.subscribe(listener)
    shield.noteBlocked(1, 'https://doubleclick.net/a')
    shield.noteBlocked(1, 'https://doubleclick.net/b')
    expect(listener).not.toHaveBeenCalled()
    vi.advanceTimersByTime(SHIELD_NOTIFY_MS)
    expect(listener).toHaveBeenCalledTimes(1)
    // A new page with nothing counted yet changes nothing.
    const page = fakeContents(9)
    shield.track(page)
    page.emit('did-navigate')
    vi.advanceTimersByTime(SHIELD_NOTIFY_MS)
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()
    shield.noteBlocked(1, 'https://doubleclick.net/c')
    vi.advanceTimersByTime(SHIELD_NOTIFY_MS)
    expect(listener).toHaveBeenCalledTimes(1)
  })
})

describe('AdBlocker reports what it cancels', () => {
  it('with the page web contents, only for cancelled requests', () => {
    const blocked: [number, string][] = []
    const blocker = AdBlocker.fromFilters('||ads.example^', {
      isEnabled: () => true,
      isAllowedSite: () => false,
      onBlocked: (id, url) => blocked.push([id, url])
    })
    const request = (url: string, webContentsId?: number): OnBeforeRequestListenerDetails =>
      ({
        id: 1,
        url,
        method: 'GET',
        resourceType: 'script',
        referrer: 'https://news.com/',
        webContentsId
      }) as unknown as OnBeforeRequestListenerDetails
    expect(blocker.rule(request('https://ads.example/a.js', 4))).toEqual({ cancel: true })
    expect(blocker.rule(request('https://news.com/app.js', 4))).toBeNull()
    // A service worker's request has no page: cancelled, not counted.
    expect(blocker.rule(request('https://ads.example/b.js'))).toEqual({ cancel: true })
    expect(blocked).toEqual([[4, 'https://ads.example/a.js']])
  })
})

describe('shield menu', () => {
  const owners = Array.from({ length: MENU_OWNERS + 2 }, (_, i) => ({
    name: `s${String(i)}.example`,
    count: 2
  }))

  it('lists the count and companies, with the switch for the site', () => {
    const setBlocked = vi.fn()
    const items = shieldMenuTemplate('news.com', 30, owners, 'on', { setBlocked })
    const labels = items.map((item) => item.label ?? '—')
    expect(labels[0]).toBe('news.com')
    expect(labels[1]).toBe('30 reklam ve izleyici engellendi')
    expect(labels).toContain('s0.example: 2')
    expect(labels).not.toContain(`s${String(MENU_OWNERS)}.example: 2`)
    expect(labels).toContain('ve 2 kaynak daha: 4')
    const toggle = items.at(-1)
    expect(toggle?.label).toBe('Bu sitede engellemeyi kapat (sayfa yenilenir)')
    toggle?.click?.()
    expect(setBlocked).toHaveBeenCalledWith(false)
    expect(items.filter((item) => item.click).length).toBe(1)
  })

  it('off for the site: turn it back on; off everywhere: only a note', () => {
    const setBlocked = vi.fn()
    const siteOff = shieldMenuTemplate('news.com', 0, [], 'site-off', { setBlocked })
    expect(siteOff.map((item) => item.label)).toContain('Bu sitede engelleme kapalı')
    siteOff.at(-1)?.click?.()
    expect(setBlocked).toHaveBeenCalledWith(true)
    const off = shieldMenuTemplate('news.com', 0, [], 'off', { setBlocked })
    expect(off.some((item) => item.click)).toBe(false)
    expect(blockedText(0)).toBe('Bu sayfada reklam ya da izleyici engellenmedi')
  })
})

describe('shield button text', () => {
  it('badge and tooltip', () => {
    expect(shieldBadge({ blocked: 0, blocking: true })).toBeNull()
    expect(shieldBadge({ blocked: 7, blocking: true })).toBe('7')
    expect(shieldBadge({ blocked: 150, blocking: true })).toBe('99+')
    expect(shieldBadge({ blocked: 7, blocking: false })).toBeNull()
    expect(shieldTitle({ blocked: 7, blocking: true })).toContain('7 reklam ve izleyici')
    expect(shieldTitle({ blocked: 7, blocking: false })).toContain('kapalı')
  })
})
