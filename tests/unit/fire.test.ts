import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  burnHosts,
  cookieBurns,
  cookieUrl,
  fireRangeStart,
  isProtected,
  originsOf,
  siteCount,
  withFireproof
} from '../../src/main/fire/fire-policy'
import { shortcutOf } from '../../src/main/app/shortcuts'
import { buildContextMenu } from '../../src/main/app/context-menu'
import { fireNotice, previewText } from '../../src/renderer/src/lib/fire'
import { FireService, type BurnableSession } from '../../src/main/fire/FireService'
import { HistoryStore } from '../../src/main/history/HistoryStore'
import { ClosedTabStack } from '../../src/main/tabs/tab-order'
import { openDatabase, type Database } from '../../src/main/storage/database'
import { parseSetting } from '../../src/main/settings/settings-schema'

describe('fireRangeStart', () => {
  const now = new Date(2026, 10, 16, 15, 30, 0)
  it('one hour back, local midnight, or the beginning', () => {
    expect(fireRangeStart('hour', now)).toBe(now.getTime() - 3_600_000)
    expect(fireRangeStart('today', now)).toBe(new Date(2026, 10, 16, 0, 0, 0).getTime())
    expect(fireRangeStart('all', now)).toBe(0)
  })
})

describe('protected sites', () => {
  const fireproof = ['mail.google.com', 'github.com']
  it('covers subdomains and the parent domain a protected site logs in on', () => {
    expect(isProtected('github.com', fireproof)).toBe(true)
    expect(isProtected('www.github.com', fireproof)).toBe(true)
    expect(isProtected('gist.github.com', fireproof)).toBe(true)
    // mail.google.com's login cookies live on google.com.
    expect(isProtected('google.com', fireproof)).toBe(true)
    expect(isProtected('youtube.com', fireproof)).toBe(false)
    expect(isProtected('notgithub.com', fireproof)).toBe(false)
  })

  it('burnHosts drops protected hosts and duplicates', () => {
    expect(
      burnHosts(
        ['www.news.com', 'news.com', 'WWW.NEWS.COM', 'github.com', 'shop.io', ''],
        fireproof
      )
    ).toEqual(['www.news.com', 'news.com', 'shop.io'])
    expect(siteCount(['www.news.com', 'news.com', 'shop.io'])).toBe(2)
  })
})

describe('cookieBurns', () => {
  const fireproof = ['github.com']
  it('everything but protected sites for "all"', () => {
    expect(cookieBurns('.tracker.net', 'all', fireproof)).toBe(true)
    expect(cookieBurns('.github.com', 'all', fireproof)).toBe(false)
    expect(cookieBurns('api.github.com', 'all', fireproof)).toBe(false)
  })

  it('for a range: cookies the burnt hosts use (own, parent and sub domains)', () => {
    const targets = ['www.news.com', 'mail.example.org']
    expect(cookieBurns('.news.com', targets, fireproof)).toBe(true)
    expect(cookieBurns('www.news.com', targets, fireproof)).toBe(true)
    expect(cookieBurns('.example.org', targets, fireproof)).toBe(true)
    expect(cookieBurns('static.news.com', targets, fireproof)).toBe(true)
    expect(cookieBurns('.other.com', targets, fireproof)).toBe(false)
    expect(cookieBurns('', targets, fireproof)).toBe(false)
  })

  it('removal address and origins', () => {
    expect(cookieUrl({ domain: '.news.com', path: '/a', secure: true })).toBe('https://news.com/a')
    expect(cookieUrl({ domain: 'news.com' })).toBe('http://news.com/')
    expect(originsOf(['www.news.com']).sort()).toEqual(
      ['http://news.com', 'http://www.news.com', 'https://news.com', 'https://www.news.com'].sort()
    )
  })
})

describe('fireproofSites setting', () => {
  it('accepts site names only, no duplicates', () => {
    expect(parseSetting('fireproofSites', ['github.com', 'mail.google.com']).ok).toBe(true)
    expect(parseSetting('fireproofSites', ['github.com', 'github.com']).ok).toBe(false)
    expect(parseSetting('fireproofSites', ['https://github.com/']).ok).toBe(false)
    expect(parseSetting('fireproofSites', 'github.com').ok).toBe(false)
  })
})

describe('HistoryStore for the fire button', () => {
  let db: Database
  let now = 0
  beforeEach(() => {
    db = openDatabase(':memory:')
  })
  afterEach(() => {
    db.close()
  })

  it('lists the origins visited since a time and removes those visits', () => {
    const history = new HistoryStore(db, () => now)
    now = 1000
    history.addVisit('https://old.example/', 'Old')
    now = 5000
    history.addVisit('https://www.news.com/a', 'A')
    now = 6000
    history.addVisit('https://www.news.com/b', 'B')
    history.addVisit('https://shop.io/', 'Shop')
    expect(history.originsSince(5000).sort()).toEqual(['https://shop.io', 'https://www.news.com'])
    expect(history.removeSince(5000)).toBe(3)
    expect(history.originsSince(0)).toEqual(['https://old.example'])
  })
})

describe('ClosedTabStack.clear', () => {
  it('forgets every closed tab', () => {
    const stack = new ClosedTabStack()
    stack.push('https://a.example/')
    stack.push('https://b.example/')
    stack.clear()
    expect(stack.size).toBe(0)
    expect(stack.pop()).toBeNull()
  })
})

describe('FireService', () => {
  interface Fake {
    session: BurnableSession
    removed: string[]
    cleared: Parameters<BurnableSession['clearData']>[0][]
    calls: string[]
  }
  const fakeSession = (fail: string[] = []): Fake => {
    const removed: string[] = []
    const cleared: Parameters<BurnableSession['clearData']>[0][] = []
    const calls: string[] = []
    const session: BurnableSession = {
      cookies: {
        get: () =>
          Promise.resolve([
            { name: 'sid', domain: '.news.com', path: '/', secure: true },
            { name: 'login', domain: '.github.com', path: '/', secure: true },
            { name: 'track', domain: '.tracker.net', path: '/', secure: false }
          ]),
        remove: (url, name) => {
          removed.push(`${url} ${name}`)
          return Promise.resolve()
        }
      },
      clearData: (options) => {
        if (fail.includes('clearData')) return Promise.reject(new Error('boom'))
        cleared.push(options)
        return Promise.resolve()
      },
      clearCache: () => {
        calls.push('cache')
        return Promise.resolve()
      },
      clearAuthCache: () => {
        calls.push('auth')
        return Promise.resolve()
      }
    }
    return { session, removed, cleared, calls }
  }

  const setup = (
    fail: string[] = []
  ): {
    fake: Fake
    service: FireService
    log: string[]
  } => {
    const fake = fakeSession(fail)
    const log: string[] = []
    const service = new FireService({
      session: fake.session,
      history: {
        originsSince: (cutoff) =>
          cutoff === 0
            ? ['https://www.news.com', 'https://github.com', 'https://old.example']
            : ['https://www.news.com', 'https://github.com:8443'],
        removeSince: (cutoff) => {
          log.push(`removeSince ${String(cutoff)}`)
          return 1
        },
        clear: () => {
          log.push('history clear')
        }
      },
      fireproof: () => ['github.com'],
      clearDownloads: () => {
        log.push('downloads')
      },
      now: () => new Date(2026, 10, 16, 15, 30, 0)
    })
    service.register({
      forgetHistory: () => {
        log.push('tabs')
      }
    })
    return { fake, service, log }
  }

  it('previews the sites of a range, never counting protected ones', () => {
    const { service } = setup()
    expect(service.preview('hour')).toEqual({
      range: 'hour',
      sites: 1,
      protectedSites: ['github.com']
    })
    expect(service.preview('all').sites).toBeNull()
  })

  it('a range burns the visited sites only and keeps protected ones', async () => {
    const { fake, service, log } = setup()
    const result = await service.burn('hour')
    expect(result).toEqual({ ok: true, sites: 1 })
    expect(fake.removed).toEqual(['https://news.com/ sid'])
    expect(fake.cleared).toHaveLength(1)
    expect(fake.cleared[0]?.origins).toContain('https://www.news.com')
    expect(fake.cleared[0]?.origins).not.toContain('https://github.com')
    expect(fake.cleared[0]?.dataTypes).not.toContain('cookies')
    expect(fake.calls).toEqual(['cache', 'auth'])
    expect(log).toEqual([
      `removeSince ${String(new Date(2026, 10, 16, 14, 30, 0).getTime())}`,
      'downloads',
      'tabs'
    ])
  })

  it('"all" burns every site except the protected ones', async () => {
    const { fake, service, log } = setup()
    expect(await service.burn('all')).toEqual({ ok: true, sites: null })
    expect(fake.removed.sort()).toEqual(['http://tracker.net/ track', 'https://news.com/ sid'])
    expect(fake.cleared[0]?.origins).toBeUndefined()
    expect(fake.cleared[0]?.excludeOrigins).toContain('https://github.com')
    expect(log).toEqual(['history clear', 'downloads', 'tabs'])
  })

  it('a failing step is reported; the other steps still run', async () => {
    const { fake, service, log } = setup(['clearData'])
    const result = await service.burn('all')
    expect(result.ok).toBe(false)
    expect(fake.calls).toEqual(['cache', 'auth'])
    expect(log).toContain('history clear')
    expect(log).toContain('tabs')
  })

  it('two clicks while burning burn once', async () => {
    const { fake, service } = setup()
    const [a, b] = await Promise.all([service.burn('all'), service.burn('all')])
    expect(a).toBe(b)
    expect(fake.calls).toEqual(['cache', 'auth'])
  })
})

describe('fire button UI pieces', () => {
  it('Ctrl+Shift+Delete opens the fire dialog', () => {
    const input = { type: 'keyDown' as const, control: true, alt: false, meta: false }
    expect(shortcutOf({ ...input, key: 'Delete', shift: true })).toBe('fire')
    expect(shortcutOf({ ...input, key: 'Delete', shift: false })).toBeNull()
  })

  it('the page menu protects / unprotects the site', () => {
    let toggled = 0
    const menu = (protectedNow: boolean): (string | undefined)[] =>
      buildContextMenu(
        {
          isEditable: false,
          selectionText: '',
          linkURL: '',
          srcURL: '',
          mediaType: 'none',
          misspelledWord: '',
          dictionarySuggestions: [],
          editFlags: { canCut: false, canCopy: false, canPaste: false, canSelectAll: false }
        },
        {
          canGoBack: false,
          canGoForward: false,
          goBack: () => undefined,
          goForward: () => undefined,
          reload: () => undefined,
          copyText: () => undefined,
          saveImage: () => undefined,
          siteFireproof: {
            protected: protectedNow,
            toggle: () => {
              toggled++
            }
          }
        }
      ).map((item) => item.label)
    expect(menu(false)).toContain('Bu siteyi yangından koru')
    expect(menu(true)).toContain('Bu sitenin yangın korumasını kaldır')
    expect(toggled).toBe(0)
  })

  it('withFireproof adds the site once and removes every related entry', () => {
    expect(withFireproof([], 'www.github.com', true)).toEqual(['github.com'])
    expect(withFireproof(['github.com'], 'gist.github.com', true)).toEqual(['github.com'])
    // A parent replaces its subdomains.
    expect(withFireproof(['mail.google.com'], 'google.com', true)).toEqual(['google.com'])
    expect(withFireproof(['google.com', 'a.io'], 'mail.google.com', false)).toEqual(['a.io'])
  })

  it('the dialog texts', () => {
    expect(previewText(null)).toBe('')
    expect(previewText({ range: 'all', sites: null, protectedSites: [] })).toContain('bütün')
    expect(previewText({ range: 'hour', sites: 0, protectedSites: [] })).toContain('girilmemiş')
    expect(previewText({ range: 'today', sites: 3, protectedSites: [] })).toContain('3 sitenin')
    expect(fireNotice({ ok: true, sites: 2 })).toBe('🔥 2 sitenin verileri silindi')
    expect(fireNotice({ ok: false, sites: null })).toContain('bazı adımlar tamamlanamadı')
  })
})
