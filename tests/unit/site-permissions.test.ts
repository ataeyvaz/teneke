import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PermissionStore } from '../../src/main/permissions/PermissionStore'
import {
  MAX_OPEN_PROMPTS,
  SitePermissions,
  type PermissionPrompt
} from '../../src/main/permissions/SitePermissions'
import { checkedKinds, requestedKinds, siteOf } from '../../src/main/permissions/permission-policy'
import { openDatabase, schemaVersion, type Database } from '../../src/main/storage/database'

const SITE = 'https://meet.example'
const OTHER = 'https://other.example'

const open: Database[] = []
function memoryDb(): Database {
  const db = openDatabase(':memory:')
  open.push(db)
  return db
}

afterEach(() => {
  for (const db of open.splice(0)) db.close()
  vi.restoreAllMocks()
})

/** A SitePermissions with a recording question bar. */
function setup(db: Database = memoryDb()) {
  const store = new PermissionStore(db)
  const site = new SitePermissions(store)
  const shown: PermissionPrompt[] = []
  const dismissed: number[] = []
  site.setPresenter({
    show: (prompt) => shown.push(prompt),
    dismiss: (id) => dismissed.push(id)
  })
  return { store, site, shown, dismissed }
}

describe('permission policy: what is asked', () => {
  it('maps requests to the kinds the user is asked about', () => {
    expect(requestedKinds('media', ['video'])).toEqual(['camera'])
    expect(requestedKinds('media', ['audio'])).toEqual(['microphone'])
    expect(requestedKinds('media', ['video', 'audio'])).toEqual(['camera', 'microphone'])
    expect(requestedKinds('media', ['audio', 'audio'])).toEqual(['microphone'])
    expect(requestedKinds('notifications', undefined)).toEqual(['notifications'])
    expect(requestedKinds('clipboard-read', undefined)).toEqual(['clipboard-read'])
  })

  it('refuses unclear media requests instead of guessing', () => {
    expect(requestedKinds('media', undefined)).toBeNull()
    expect(requestedKinds('media', [])).toBeNull()
    expect(requestedKinds('media', ['video', 'screen'])).toBeNull()
  })

  it.each([
    'geolocation', // no working location source yet (see shared/permissions.ts)
    'display-capture',
    'usb',
    'hid',
    'serial',
    'bluetooth',
    'midi',
    'midiSysex',
    'speaker-selection',
    'fullscreen',
    'unknown',
    ''
  ])('never asks the user about %s', (permission) => {
    expect(requestedKinds(permission, ['video'])).toBeNull()
    expect(checkedKinds(permission, 'video')).toBeNull()
  })

  it('a media check without a clear type needs camera and microphone', () => {
    expect(checkedKinds('media', 'video')).toEqual(['camera'])
    expect(checkedKinds('media', 'audio')).toEqual(['microphone'])
    expect(checkedKinds('media', 'unknown')).toEqual(['camera', 'microphone'])
    expect(checkedKinds('media', undefined)).toEqual(['camera', 'microphone'])
  })

  it('keys decisions by website origin only', () => {
    expect(siteOf('https://meet.example/room/1?x=2#y')).toBe(SITE)
    expect(siteOf('http://127.0.0.1:8080/a')).toBe('http://127.0.0.1:8080')
    for (const url of [
      'app://ui/index.html',
      'file:///C:/a.html',
      'about:blank',
      'data:text/html,x',
      'javascript:1',
      ''
    ]) {
      expect(siteOf(url)).toBe('')
    }
  })
})

describe('PermissionStore', () => {
  it('migrates the database to the site_permissions schema', () => {
    const db = memoryDb()
    // Migration 2 created the table; later migrations add others.
    expect(schemaVersion(db)).toBeGreaterThanOrEqual(2)
    const table = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'site_permissions'")
      .get()
    expect(table).toEqual({ name: 'site_permissions' })
  })

  it('remembers, replaces and forgets answers', () => {
    const store = new PermissionStore(memoryDb(), () => 1000)
    expect(store.get(SITE, 'camera')).toBeNull()
    store.set(SITE, 'camera', 'allow')
    store.set(SITE, 'microphone', 'deny')
    store.set(OTHER, 'notifications', 'allow')
    store.set(SITE, 'camera', 'deny')
    expect(store.get(SITE, 'camera')).toBe('deny')
    expect(store.list()).toEqual([
      { site: SITE, kind: 'camera', decision: 'deny', updatedAt: 1000 },
      { site: SITE, kind: 'microphone', decision: 'deny', updatedAt: 1000 },
      { site: OTHER, kind: 'notifications', decision: 'allow', updatedAt: 1000 }
    ])
    store.remove(SITE, 'camera')
    expect(store.get(SITE, 'camera')).toBeNull()
    expect(store.get(SITE, 'microphone')).toBe('deny')
    store.remove(OTHER)
    expect(store.list()).toEqual([
      { site: SITE, kind: 'microphone', decision: 'deny', updatedAt: 1000 }
    ])
  })

  it('keeps answers across restarts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'teneke-perm-'))
    try {
      const file = join(dir, 'teneke.db')
      const first = openDatabase(file)
      new PermissionStore(first).set(SITE, 'camera', 'allow')
      first.close()
      const again = openDatabase(file)
      expect(new PermissionStore(again).get(SITE, 'camera')).toBe('allow')
      again.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('never stores a decision for something that is not a website origin', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const store = new PermissionStore(memoryDb())
    for (const site of ['', 'app://ui', 'file://', 'https://meet.example/path', 'meet.example']) {
      store.set(site, 'camera', 'allow')
    }
    expect(store.list()).toEqual([])
    expect(warn).toHaveBeenCalledTimes(5)
  })

  it('ignores damaged rows instead of granting from them', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const db = memoryDb()
    const insert = db.prepare(
      'INSERT INTO site_permissions (site, kind, decision, updated_at) VALUES (?, ?, ?, ?)'
    )
    insert.run('https://ok.example', 'camera', 'allow', 1)
    insert.run('https://ok.example', 'usb', 'allow', 1) // not a kind we ask about
    insert.run('app://ui', 'camera', 'allow', 1) // not a website
    insert.run('https://ok.example/path', 'microphone', 'allow', 1) // not an origin
    const store = new PermissionStore(db)
    expect(store.list().map(({ site, kind }) => `${site} ${kind}`)).toEqual([
      'https://ok.example camera'
    ])
    expect(warn).toHaveBeenCalledTimes(3)
  })

  it('the database itself refuses an unknown decision', () => {
    const db = memoryDb()
    expect(() =>
      db
        .prepare(
          'INSERT INTO site_permissions (site, kind, decision, updated_at) VALUES (?, ?, ?, ?)'
        )
        .run(SITE, 'camera', 'maybe', 1)
    ).toThrow()
  })
})

describe('SitePermissions', () => {
  it('denies undecided requests when there is nobody to ask', () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const site = new SitePermissions(new PermissionStore(memoryDb()))
    const done = vi.fn()
    site.request(1, SITE, ['camera'], done)
    expect(done).toHaveBeenCalledExactlyOnceWith(false)
    expect(site.openPrompts()).toEqual([])
  })

  it('asks, and waits for the answer', () => {
    const { site, shown } = setup()
    const done = vi.fn()
    site.request(7, SITE, ['camera', 'microphone'], done)
    expect(done).not.toHaveBeenCalled()
    expect(shown).toEqual([{ id: 1, tabId: 7, site: SITE, kinds: ['camera', 'microphone'] }])
    expect(site.isGranted(7, SITE, ['camera'])).toBe(false)
  })

  it('"Her zaman izin ver" grants, is stored, and is not asked again in any tab', () => {
    const { site, store, shown, dismissed } = setup()
    const done = vi.fn()
    site.request(7, SITE, ['camera'], done)
    expect(site.answer(1, 'allow-always')).toBe(true)
    expect(done).toHaveBeenCalledExactlyOnceWith(true)
    expect(dismissed).toEqual([1])
    expect(store.get(SITE, 'camera')).toBe('allow')
    const again = vi.fn()
    site.request(8, SITE, ['camera'], again)
    expect(again).toHaveBeenCalledExactlyOnceWith(true)
    expect(shown).toHaveLength(1)
    expect(site.isGranted(null, SITE, ['camera'])).toBe(true)
  })

  it('"Reddet" denies, is stored, and the site cannot ask again', () => {
    const { site, store, shown } = setup()
    const done = vi.fn()
    site.request(7, SITE, ['notifications'], done)
    site.answer(1, 'deny')
    expect(done).toHaveBeenCalledExactlyOnceWith(false)
    expect(store.get(SITE, 'notifications')).toBe('deny')
    const again = vi.fn()
    site.request(7, SITE, ['notifications'], again)
    expect(again).toHaveBeenCalledExactlyOnceWith(false)
    expect(shown).toHaveLength(1)
  })

  it('"Bu sefer izin ver" holds for that tab and site only, stores nothing, ends with the tab', () => {
    const { site, store, shown } = setup()
    site.request(7, SITE, ['camera'], vi.fn())
    site.answer(1, 'allow-once')
    expect(store.list()).toEqual([])
    expect(site.isGranted(7, SITE, ['camera'])).toBe(true)
    expect(site.isGranted(7, SITE, ['microphone'])).toBe(false)
    expect(site.isGranted(8, SITE, ['camera'])).toBe(false) // another tab
    expect(site.isGranted(7, OTHER, ['camera'])).toBe(false) // same tab, another site
    expect(site.isGranted(null, SITE, ['camera'])).toBe(false)
    // Navigating within the tab keeps it (it is keyed by site)...
    site.cancelTab(7)
    expect(site.isGranted(7, SITE, ['camera'])).toBe(true)
    // ...closing the tab forgets it.
    site.forgetTab(7)
    expect(site.isGranted(7, SITE, ['camera'])).toBe(false)
    site.request(7, SITE, ['camera'], vi.fn())
    expect(shown).toHaveLength(2)
  })

  it('asks only for what is not decided yet', () => {
    const { site, store, shown } = setup()
    store.set(SITE, 'camera', 'allow')
    const done = vi.fn()
    site.request(7, SITE, ['camera', 'microphone'], done)
    expect(shown[0]?.kinds).toEqual(['microphone'])
    site.answer(1, 'allow-always')
    expect(done).toHaveBeenCalledExactlyOnceWith(true)
    expect(site.isGranted(7, SITE, ['camera', 'microphone'])).toBe(true)
  })

  it('one remembered "Reddet" denies the whole request without asking', () => {
    const { site, store, shown } = setup()
    store.set(SITE, 'microphone', 'deny')
    const done = vi.fn()
    site.request(7, SITE, ['camera', 'microphone'], done)
    expect(done).toHaveBeenCalledExactlyOnceWith(false)
    expect(shown).toEqual([])
    expect(store.get(SITE, 'camera')).toBeNull()
  })

  it('a remembered "Reddet" wins over "this time" in the same tab', () => {
    const { site, store } = setup()
    site.request(7, SITE, ['camera'], vi.fn())
    site.answer(1, 'allow-once')
    store.set(SITE, 'camera', 'deny')
    expect(site.isGranted(7, SITE, ['camera'])).toBe(false)
  })

  it('leaving the page denies the open question and remembers nothing', () => {
    const { site, store, dismissed } = setup()
    const done = vi.fn()
    site.request(7, SITE, ['camera'], done)
    site.cancelTab(7)
    expect(done).toHaveBeenCalledExactlyOnceWith(false)
    expect(dismissed).toEqual([1])
    expect(store.list()).toEqual([])
    expect(site.answer(1, 'allow-always')).toBe(false) // too late
    expect(store.list()).toEqual([])
    expect(done).toHaveBeenCalledTimes(1)
  })

  it('answers each question only once and rejects unknown ids', () => {
    const { site, store } = setup()
    const done = vi.fn()
    site.request(7, SITE, ['camera'], done)
    expect(site.answer(99, 'allow-always')).toBe(false)
    expect(site.answer(1, 'deny')).toBe(true)
    expect(site.answer(1, 'allow-always')).toBe(false)
    expect(done).toHaveBeenCalledExactlyOnceWith(false)
    expect(store.get(SITE, 'camera')).toBe('deny')
  })

  it('a tab has one open question at a time; more are denied', () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const { site, shown } = setup()
    const first = vi.fn()
    const second = vi.fn()
    site.request(7, SITE, ['camera'], first)
    site.request(7, SITE, ['notifications'], second)
    expect(second).toHaveBeenCalledExactlyOnceWith(false)
    expect(first).not.toHaveBeenCalled()
    expect(shown).toHaveLength(1)
    // Another tab may still ask.
    site.request(8, OTHER, ['camera'], vi.fn())
    expect(shown).toHaveLength(2)
  })

  it('limits the number of open questions across tabs', () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const { site, shown } = setup()
    for (let tab = 1; tab <= MAX_OPEN_PROMPTS; tab++) site.request(tab, SITE, ['camera'], vi.fn())
    const extra = vi.fn()
    site.request(999, SITE, ['camera'], extra)
    expect(extra).toHaveBeenCalledExactlyOnceWith(false)
    expect(shown).toHaveLength(MAX_OPEN_PROMPTS)
  })

  it('never grants or asks for a non-website or an empty request', () => {
    const { site, shown } = setup()
    const done = vi.fn()
    site.request(7, '', ['camera'], done)
    site.request(7, SITE, [], done)
    expect(done.mock.calls).toEqual([[false], [false]])
    expect(shown).toEqual([])
    expect(site.isGranted(7, '', ['camera'])).toBe(false)
    expect(site.isGranted(7, SITE, [])).toBe(false)
  })

  it('still records the answer when the asking page is gone', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { site, store } = setup()
    site.request(7, SITE, ['camera'], () => {
      throw new Error('Object has been destroyed')
    })
    expect(site.answer(1, 'deny')).toBe(true)
    expect(store.get(SITE, 'camera')).toBe('deny')
    expect(site.openPrompts()).toEqual([])
  })
})
