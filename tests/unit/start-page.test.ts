import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type StartPageSettings } from '../../src/shared/settings'
import {
  DEFAULT_PINNED_SITES,
  MAX_CUSTOM_SITES,
  MAX_PINNED_SITES,
  START_CATEGORIES
} from '../../src/shared/start-sites'
import { normalizeCustomSites, parseSetting } from '../../src/main/settings/settings-schema'
import {
  addCustomSite,
  canPin,
  hiddenGroups,
  pinnedTiles,
  removeCustomSite,
  tileFor,
  tileLetter,
  toggleCollapsed,
  toggleHidden,
  togglePin,
  visibleGroups
} from '../../src/renderer/src/lib/start-page'

const SEARCH = 'https://duckduckgo.com/?q=%s'

function settingsWith(changes: Partial<StartPageSettings> = {}): StartPageSettings {
  return { ...DEFAULT_SETTINGS.startPage, ...changes }
}

describe('built-in site list', () => {
  const sites = START_CATEGORIES.flatMap((category) => [...category.sites])

  it('has unique ids and addresses', () => {
    expect(new Set(sites.map((site) => site.id)).size).toBe(sites.length)
    expect(new Set(sites.map((site) => site.url)).size).toBe(sites.length)
    expect(new Set(START_CATEGORIES.map((c) => c.id)).size).toBe(START_CATEGORIES.length)
  })

  it('only holds https addresses a tab may open', () => {
    for (const site of sites) {
      expect(new URL(site.url).protocol, site.url).toBe('https:')
      expect(parseSetting('homepage', site.url).ok, site.url).toBe(true)
    }
  })

  it('has icon-file-safe ids', () => {
    for (const site of sites) expect(site.id).toMatch(/^[a-z0-9-]+$/)
  })

  it('every site has exactly one bundled icon (npm script: node scripts/fetch-start-icons.mjs)', () => {
    const files = readdirSync(join('src', 'renderer', 'src', 'assets', 'start-icons'))
    const ids = files.map((file) => file.replace(/\.(png|jpg)$/, ''))
    expect(ids.toSorted()).toEqual(sites.map((site) => site.id).toSorted())
  })

  it('default favourites are built-in sites and pass the setting check', () => {
    expect(DEFAULT_PINNED_SITES.length).toBe(MAX_PINNED_SITES)
    for (const url of DEFAULT_PINNED_SITES) expect(tileFor(url, settingsWith())).not.toBeNull()
    expect(parseSetting('startPage', DEFAULT_SETTINGS.startPage).ok).toBe(true)
  })
})

describe('tiles', () => {
  it('pinned tiles follow the stored order and skip unknown addresses', () => {
    const settings = settingsWith({
      pinned: ['https://github.com/', 'https://gone.example/', 'https://claude.ai/']
    })
    expect(pinnedTiles(settings).map((tile) => tile.name)).toEqual(['GitHub', 'Claude'])
  })

  it('custom sites get their own group without an icon; hidden groups are left out', () => {
    const settings = settingsWith({
      customSites: [{ name: 'Benim', url: 'https://mine.example/' }],
      hiddenCategories: ['news'],
      collapsedCategories: ['custom']
    })
    const groups = visibleGroups(settings)
    expect(groups.some((group) => group.id === 'news')).toBe(false)
    const custom = groups.at(-1)
    expect(custom).toMatchObject({ id: 'custom', name: 'Eklediğim siteler', collapsed: true })
    expect(custom?.tiles).toEqual([{ name: 'Benim', url: 'https://mine.example/', iconId: null }])
    expect(hiddenGroups(settings)).toEqual([{ id: 'news', name: 'Haber' }])
  })

  it('no custom group while the user has not added a site', () => {
    expect(visibleGroups(settingsWith()).some((group) => group.id === 'custom')).toBe(false)
  })

  it('letter for sites without an icon', () => {
    expect(tileLetter('işim')).toBe('İ')
    expect(tileLetter('  9gag')).toBe('9')
    expect(tileLetter('—')).toBe('•')
  })
})

describe('changes', () => {
  it('pins at the end, unpins, and refuses a ninth favourite', () => {
    const empty = settingsWith({ pinned: [] })
    const one = togglePin(empty, 'https://github.com/')
    expect(one.pinned).toEqual(['https://github.com/'])
    expect(togglePin(one, 'https://github.com/').pinned).toEqual([])

    const full = settingsWith()
    expect(canPin(full)).toBe(false)
    expect(togglePin(full, 'https://lichess.org/')).toBe(full)
  })

  it('toggles hidden and folded categories', () => {
    const hidden = toggleHidden(settingsWith(), 'games')
    expect(hidden.hiddenCategories).toEqual(['games'])
    expect(toggleHidden(hidden, 'games').hiddenCategories).toEqual([])
    expect(toggleCollapsed(settingsWith(), 'ai').collapsedCategories).toEqual(['ai'])
  })

  it('adds a site as typed (main makes the address) and explains refusals', () => {
    const added = addCustomSite(settingsWith(), '  Benim  ', ' mine.example ')
    expect(added).toEqual({
      ok: true,
      settings: { ...settingsWith(), customSites: [{ name: 'Benim', url: 'mine.example' }] }
    })
    expect(addCustomSite(settingsWith(), ' ', 'a.com')).toMatchObject({ ok: false })
    expect(addCustomSite(settingsWith(), 'A', ' ')).toMatchObject({ ok: false })
    expect(addCustomSite(settingsWith(), 'x'.repeat(41), 'a.com')).toMatchObject({ ok: false })
    const many = settingsWith({
      customSites: Array.from({ length: MAX_CUSTOM_SITES }, (_, i) => ({
        name: String(i),
        url: `https://s${String(i)}.example/`
      }))
    })
    expect(addCustomSite(many, 'A', 'a.com')).toMatchObject({ ok: false })
  })

  it('removing a custom site also unpins it', () => {
    const url = 'https://mine.example/'
    const settings = settingsWith({ pinned: [url], customSites: [{ name: 'Benim', url }] })
    expect(removeCustomSite(settings, url)).toMatchObject({ pinned: [], customSites: [] })
  })
})

describe('start page setting check (main process)', () => {
  const check = (value: unknown): boolean => parseSetting('startPage', value).ok

  it('accepts the defaults and refuses broken arrangements', () => {
    expect(check(settingsWith())).toBe(true)
    expect(check(settingsWith({ pinned: ['javascript:alert(1)'] }))).toBe(false)
    expect(check(settingsWith({ pinned: ['https://a.com/', 'https://a.com/'] }))).toBe(false)
    expect(check(settingsWith({ hiddenCategories: ['nope'] }))).toBe(false)
    expect(check(settingsWith({ collapsedCategories: ['news', 'news'] }))).toBe(false)
    expect(check(settingsWith({ customSites: [{ name: 'a\u0007', url: 'https://a.com/' }] }))).toBe(
      false
    )
    expect(
      check(
        settingsWith({
          customSites: [
            { name: 'a', url: 'https://a.com/' },
            { name: 'b', url: 'https://a.com/' }
          ]
        })
      )
    ).toBe(false)
    expect(check({ pinned: [] })).toBe(false)
  })

  it('new tab choice is start or homepage only', () => {
    expect(parseSetting('newTabPage', 'start').ok).toBe(true)
    expect(parseSetting('newTabPage', 'homepage').ok).toBe(true)
    expect(parseSetting('newTabPage', 'about:blank').ok).toBe(false)
  })
})

describe('normalizeCustomSites', () => {
  it('turns typed addresses into URLs like the address bar', () => {
    const value = settingsWith({ customSites: [{ name: 'A', url: 'example.com/x' }] })
    expect(normalizeCustomSites(value, SEARCH)).toEqual({
      ...value,
      customSites: [{ name: 'A', url: 'https://example.com/x' }]
    })
  })

  it('refuses a search or a blank page as a site', () => {
    expect(
      normalizeCustomSites(settingsWith({ customSites: [{ name: 'A', url: 'kedi mama' }] }), SEARCH)
    ).toBeNull()
    expect(
      normalizeCustomSites(
        settingsWith({ customSites: [{ name: 'A', url: 'about:blank' }] }),
        SEARCH
      )
    ).toBeNull()
  })

  it('leaves odd shapes for the schema to refuse', () => {
    expect(normalizeCustomSites(null, SEARCH)).toBeNull()
    expect(normalizeCustomSites('x', SEARCH)).toBe('x')
    const odd = { customSites: [{ name: 'A', url: 5 }] }
    expect(normalizeCustomSites(odd, SEARCH)).toBe(odd)
    expect(parseSetting('startPage', odd).ok).toBe(false)
    const tooMany = settingsWith({
      customSites: Array.from({ length: MAX_CUSTOM_SITES + 1 }, () => ({ name: 'a', url: 'a.com' }))
    })
    expect(normalizeCustomSites(tooMany, SEARCH)).toBe(tooMany)
    expect(parseSetting('startPage', tooMany).ok).toBe(false)
  })
})
