import { describe, expect, it, vi } from 'vitest'
import {
  MAX_SITE_KEY_LENGTH,
  type SitePermissionDecision,
  type SitePermissionKind
} from '../../src/shared/permissions'
import { removeSitePermissionArgs } from '../../src/main/ipc/schemas'
import {
  PermissionPrompts,
  type SitePermissionSettings
} from '../../src/main/permissions/PermissionPrompts'
import type { StoredSitePermission } from '../../src/main/permissions/PermissionStore'
import { MAX_IGNORED_PROMPTS, SitePermissions } from '../../src/main/permissions/SitePermissions'
import {
  mediaNames,
  siteMenuTemplate,
  type SiteMenuActions,
  type SiteMenuItem
} from '../../src/main/permissions/site-menu'
import {
  groupBySite,
  isWebsiteUrl,
  siteButtonTitle
} from '../../src/renderer/src/lib/permission-prompt'

const SITE = 'https://example.com'

/** A store that lives in memory (the real one is covered in site-permissions.test.ts). */
function fakeStore(): SitePermissionSettings {
  const rows = new Map<string, StoredSitePermission>()
  const key = (site: string, kind: string): string => `${site} ${kind}`
  return {
    get: (site, kind) => rows.get(key(site, kind))?.decision ?? null,
    set: (site, kind, decision) => {
      rows.set(key(site, kind), { site, kind, decision, updatedAt: 0 })
    },
    remove: (site, kind) => {
      for (const [id, row] of rows) {
        if (row.site === site && (kind === undefined || row.kind === kind)) rows.delete(id)
      }
    },
    list: () => [...rows.values()]
  }
}

function setup(): { site: SitePermissions; prompts: PermissionPrompts; changed: () => number } {
  const store = fakeStore()
  const site = new SitePermissions(store)
  const prompts = new PermissionPrompts(site, store)
  const listener = vi.fn()
  prompts.subscribe(listener)
  return { site, prompts, changed: () => listener.mock.calls.length }
}

describe('camera / microphone a page was let use', () => {
  it('is recorded when a request is granted, and windows are told', () => {
    const { site, prompts, changed } = setup()
    prompts.decide(SITE, 'camera', 'allow')
    const before = changed()
    site.request(10, SITE, ['camera'], vi.fn())
    expect(prompts.mediaInUse(10)).toEqual(['camera'])
    expect(prompts.mediaInUse(11)).toEqual([])
    expect(changed()).toBe(before + 1)
  })

  it('is recorded after the user answers "allow", not after "deny"', () => {
    const { site, prompts } = setup()
    site.request(10, SITE, ['camera', 'microphone'], vi.fn())
    expect(prompts.mediaInUse(10)).toEqual([])
    prompts.answer(prompts.open()[0]?.id ?? 0, 'allow-once')
    expect(prompts.mediaInUse(10)).toEqual(['camera', 'microphone'])

    site.request(11, 'https://other.example', ['microphone'], vi.fn())
    prompts.answer(prompts.open()[0]?.id ?? 0, 'deny')
    expect(prompts.mediaInUse(11)).toEqual([])
  })

  it('does not count notifications or clipboard reading', () => {
    const { site, prompts } = setup()
    prompts.decide(SITE, 'notifications', 'allow')
    prompts.decide(SITE, 'clipboard-read', 'allow')
    site.request(10, SITE, ['notifications'], vi.fn())
    site.request(10, SITE, ['clipboard-read'], vi.fn())
    expect(prompts.mediaInUse(10)).toEqual([])
  })

  it('ends when the page goes away (navigation) or the tab closes', () => {
    const { site, prompts, changed } = setup()
    site.noteUse(10, ['camera'])
    site.noteUse(11, ['microphone'])
    const before = changed()
    site.cancelTab(10)
    expect(prompts.mediaInUse(10)).toEqual([])
    expect(changed()).toBe(before + 1)
    site.forgetTab(11)
    expect(prompts.mediaInUse(11)).toEqual([])
    // Nothing to forget: nobody is bothered.
    site.cancelTab(12)
    expect(changed()).toBe(before + 2)
  })

  it('tells the windows only when something really changed', () => {
    const { site, changed } = setup()
    site.noteUse(10, ['camera'])
    const before = changed()
    site.noteUse(10, ['camera'])
    site.noteUse(10, ['notifications'])
    expect(changed()).toBe(before)
  })
})

describe('remembered answers (settings list, site menu)', () => {
  it('lists entries with a ready label', () => {
    const { prompts } = setup()
    prompts.decide(SITE, 'camera', 'allow')
    prompts.decide('http://127.0.0.1:5000', 'notifications', 'deny')
    expect(prompts.entries()).toEqual([
      { site: SITE, label: 'example.com', kind: 'camera', decision: 'allow' },
      {
        site: 'http://127.0.0.1:5000',
        label: 'http://127.0.0.1:5000',
        kind: 'notifications',
        decision: 'deny'
      }
    ])
  })

  it('a choice in the site menu decides later requests without a question', () => {
    const { site, prompts } = setup()
    prompts.decide(SITE, 'microphone', 'deny')
    const denied = vi.fn()
    site.request(10, SITE, ['microphone'], denied)
    expect(denied).toHaveBeenCalledWith(false)
    expect(prompts.open()).toEqual([])

    // "Sor": forgotten, so the site is asked about again.
    prompts.decide(SITE, 'microphone', null)
    site.request(10, SITE, ['microphone'], vi.fn())
    expect(prompts.open()).toHaveLength(1)
  })

  it('refuses anything that is not a website origin', () => {
    const { prompts } = setup()
    for (const bad of ['', 'example.com', 'https://example.com/path', 'file:///C:/x', 'app://ui']) {
      expect(prompts.decide(bad, 'camera', 'allow')).toBe(false)
    }
    expect(prompts.decide(SITE, 'usb' as SitePermissionKind, 'allow')).toBe(false)
    expect(prompts.entries()).toEqual([])
  })

  it('forgets one stored answer; an unknown entry changes nothing', () => {
    const { prompts } = setup()
    prompts.decide(SITE, 'camera', 'allow')
    prompts.decide(SITE, 'microphone', 'allow')
    expect(prompts.forget('https://nobody.example', 'camera')).toBe(false)
    expect(prompts.forget(SITE, 'notifications')).toBe(false)
    expect(prompts.forget(SITE, 'camera')).toBe(true)
    expect(prompts.entries().map((entry) => entry.kind)).toEqual(['microphone'])
  })
})

describe('siteMenuTemplate', () => {
  const none: Record<SitePermissionKind, SitePermissionDecision | null> = {
    camera: null,
    microphone: null,
    notifications: null,
    'clipboard-read': null,
    popups: null
  }
  const NO_POPUPS = { blocked: 0, lastHost: null }
  const actions = () => ({
    decide: vi.fn<SiteMenuActions['decide']>(),
    reload: vi.fn<SiteMenuActions['reload']>(),
    openBlockedPopup: vi.fn<SiteMenuActions['openBlockedPopup']>()
  })
  const find = (items: SiteMenuItem[], start: string): SiteMenuItem | undefined =>
    items.find((item) => item.label?.startsWith(start))

  it('names the site and shows the state of all four permissions', () => {
    const items = siteMenuTemplate(
      'example.com',
      { ...none, camera: 'allow' },
      [],
      NO_POPUPS,
      actions()
    )
    expect(items[0]).toEqual({ label: 'example.com için izinler', enabled: false })
    expect(find(items, 'Kamera')?.label).toBe('Kamera: izinli')
    expect(find(items, 'Mikrofon')?.label).toBe('Mikrofon: sorulur')
    expect(find(items, 'Bildirimler')?.label).toBe('Bildirimler: sorulur')
    expect(find(items, 'Pano okuma')?.label).toBe('Pano okuma: sorulur')
  })

  it('marks the current choice and stores another one when clicked', () => {
    const act = actions()
    const items = siteMenuTemplate('example.com', { ...none, camera: 'deny' }, [], NO_POPUPS, act)
    const choices = find(items, 'Kamera')?.submenu ?? []
    expect(choices.map((choice) => choice.checked)).toEqual([false, false, true])

    choices[2]?.click?.() // already chosen: nothing to do
    expect(act.decide).not.toHaveBeenCalled()
    choices[1]?.click?.()
    expect(act.decide).toHaveBeenCalledWith('camera', 'allow')
    choices[0]?.click?.()
    expect(act.decide).toHaveBeenLastCalledWith('camera', null)
  })

  it('says what the page may be using, and offers a reload', () => {
    const act = actions()
    const items = siteMenuTemplate('example.com', none, ['camera', 'microphone'], NO_POPUPS, act)
    expect(items[1]).toEqual({
      label: 'Bu sayfa şu an kamerayı ve mikrofonu kullanabilir',
      enabled: false
    })
    items.at(-1)?.click?.()
    expect(act.reload).toHaveBeenCalledTimes(1)
  })

  it('pop-ups: blocked unless allowed; nothing to ask, so only two choices', () => {
    const act = actions()
    const items = siteMenuTemplate('example.com', none, [], NO_POPUPS, act)
    const popups = find(items, 'Açılır pencereler')
    expect(popups?.label).toBe('Açılır pencereler: tıklamadan açılanlar engellenir')
    expect(popups?.submenu?.map((choice) => choice.checked)).toEqual([true, false])
    popups?.submenu?.[1]?.click?.()
    expect(act.decide).toHaveBeenCalledWith('popups', 'allow')

    const allowed = siteMenuTemplate(
      'example.com',
      { ...none, popups: 'allow' },
      [],
      NO_POPUPS,
      act
    )
    expect(find(allowed, 'Açılır pencereler')?.label).toBe('Açılır pencereler: izinli')
    find(allowed, 'Açılır pencereler')?.submenu?.[0]?.click?.()
    expect(act.decide).toHaveBeenLastCalledWith('popups', null)
    // Nothing about blocked pop-ups while none was blocked.
    expect(find(items, 'Bu sayfa')).toBeUndefined()
    expect(find(items, 'Engellenen')).toBeUndefined()
  })

  it('offers to open the last blocked pop-up, naming where it goes', () => {
    const act = actions()
    const items = siteMenuTemplate(
      'example.com',
      none,
      [],
      { blocked: 3, lastHost: 'ads.example' },
      act
    )
    expect(find(items, 'Bu sayfa 3 açılır pencere')?.enabled).toBe(false)
    find(items, 'Engellenen pencereyi aç: ads.example')?.click?.()
    expect(act.openBlockedPopup).toHaveBeenCalledTimes(1)

    // Already opened (or its address is not a website): only the count is left.
    const spent = siteMenuTemplate('example.com', none, [], { blocked: 3, lastHost: null }, act)
    expect(find(spent, 'Bu sayfa 3 açılır pencere')).toBeDefined()
    expect(find(spent, 'Engellenen')).toBeUndefined()
  })

  it('mediaNames', () => {
    expect(mediaNames(['microphone'])).toBe('mikrofonu')
    expect(mediaNames(['microphone', 'camera'])).toBe('kamerayı ve mikrofonu')
  })
})

describe('removeSitePermissionArgs', () => {
  it('accepts a site key and a known kind', () => {
    expect(removeSitePermissionArgs.safeParse([SITE, 'camera']).success).toBe(true)
  })

  it('rejects anything else', () => {
    const bad: unknown[][] = [
      [],
      [SITE],
      [SITE, 'usb'],
      ['', 'camera'],
      ['x'.repeat(MAX_SITE_KEY_LENGTH + 1), 'camera'],
      [42, 'camera'],
      [SITE, 'camera', 'extra']
    ]
    for (const args of bad) expect(removeSitePermissionArgs.safeParse(args).success).toBe(false)
  })
})

describe('toolbar button and settings list helpers', () => {
  it('the button is for websites only', () => {
    expect(isWebsiteUrl('https://example.com/')).toBe(true)
    expect(isWebsiteUrl('http://127.0.0.1:5000/')).toBe(true)
    expect(isWebsiteUrl('')).toBe(false)
    expect(isWebsiteUrl('about:blank')).toBe(false)
    expect(isWebsiteUrl('app://ui/index.html')).toBe(false)
  })

  it('the tooltip says what the page may be using', () => {
    expect(siteButtonTitle([])).toBe('Bu sitenin izinleri (kamera, mikrofon, bildirim, pano)')
    expect(siteButtonTitle(['camera'])).toContain('Bu sayfa kamerayı kullanabilir')
    expect(siteButtonTitle(['camera', 'microphone'])).toContain('kamerayı ve mikrofonu')
  })

  it('groups the list by site, keeping the order', () => {
    const groups = groupBySite([
      { site: 'https://a.example', label: 'a.example', kind: 'camera', decision: 'allow' },
      { site: 'https://a.example', label: 'a.example', kind: 'microphone', decision: 'deny' },
      { site: 'https://b.example', label: 'b.example', kind: 'camera', decision: 'allow' }
    ])
    expect(groups.map((group) => [group.label, group.entries.length])).toEqual([
      ['a.example', 2],
      ['b.example', 1]
    ])
  })
})

describe('a site whose question keeps being ignored', () => {
  const ignoreOnce = (site: SitePermissions, tabId: number, kind: SitePermissionKind): void => {
    site.request(tabId, SITE, [kind], vi.fn())
    site.cancelTab(tabId) // the user walked away without answering
  }

  it('stops asking after several ignored questions, without storing anything', () => {
    const { site, prompts } = setup()
    for (let i = 0; i < MAX_IGNORED_PROMPTS; i++) ignoreOnce(site, 10, 'notifications')
    const done = vi.fn()
    site.request(10, SITE, ['notifications'], done)
    expect(done).toHaveBeenCalledWith(false)
    expect(prompts.open()).toEqual([])
    expect(prompts.entries()).toEqual([])
  })

  it('is counted per site and per permission', () => {
    const { site, prompts } = setup()
    for (let i = 0; i < MAX_IGNORED_PROMPTS; i++) ignoreOnce(site, 10, 'notifications')
    site.request(10, SITE, ['camera'], vi.fn())
    expect(prompts.open()).toHaveLength(1)
    site.request(11, 'https://other.example', ['notifications'], vi.fn())
    expect(prompts.open()).toHaveLength(2)
  })

  it('an answer shows the user does react: the count starts over', () => {
    const { site, prompts } = setup()
    for (let i = 0; i < MAX_IGNORED_PROMPTS - 1; i++) ignoreOnce(site, 10, 'camera')
    site.request(10, SITE, ['camera'], vi.fn())
    prompts.answer(prompts.open()[0]?.id ?? 0, 'allow-once')
    site.forgetTab(10) // "this time" is over
    for (let i = 0; i < MAX_IGNORED_PROMPTS - 1; i++) ignoreOnce(site, 11, 'camera')
    site.request(11, SITE, ['camera'], vi.fn())
    expect(prompts.open()).toHaveLength(1)
  })

  it('the user can still decide in the site menu', () => {
    const { site, prompts } = setup()
    for (let i = 0; i < MAX_IGNORED_PROMPTS; i++) ignoreOnce(site, 10, 'camera')
    prompts.decide(SITE, 'camera', 'allow')
    const done = vi.fn()
    site.request(10, SITE, ['camera'], done)
    expect(done).toHaveBeenCalledWith(true)
  })
})
