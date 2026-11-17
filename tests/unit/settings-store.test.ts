import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, searchTemplateOf } from '../../src/shared/settings'
import { SettingsStore } from '../../src/main/settings/SettingsStore'
import { parseSetting } from '../../src/main/settings/settings-schema'
import { openDatabase, schemaVersion, type Database } from '../../src/main/storage/database'

const open: Database[] = []
function memoryDb(): Database {
  const db = openDatabase(':memory:')
  open.push(db)
  return db
}

afterEach(() => {
  for (const db of open.splice(0)) db.close()
})

describe('database', () => {
  it('creates the schema once and remembers its version', () => {
    const dir = mkdtempSync(join(tmpdir(), 'teneke-db-'))
    try {
      const file = join(dir, 'teneke.db')
      const first = openDatabase(file)
      expect(schemaVersion(first)).toBe(10)
      first.close()
      const again = openDatabase(file)
      expect(schemaVersion(again)).toBe(10)
      again.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('SettingsStore', () => {
  it('starts with the defaults', () => {
    expect(new SettingsStore(memoryDb()).get()).toEqual(DEFAULT_SETTINGS)
  })

  it('stores valid values, tells subscribers and keeps them after reopening', () => {
    const dir = mkdtempSync(join(tmpdir(), 'teneke-db-'))
    try {
      const file = join(dir, 'teneke.db')
      const db = openDatabase(file)
      const store = new SettingsStore(db)
      const listener = vi.fn()
      store.subscribe(listener)
      expect(store.set('searchEngine', 'brave')).toBe(true)
      expect(store.set('dualSearch', true)).toBe(true)
      expect(
        store.set('weather', {
          enabled: false,
          place: { name: 'Kadıköy, İstanbul', latitude: 40.99, longitude: 29.03 }
        })
      ).toBe(true)
      expect(listener).toHaveBeenCalledTimes(3)
      expect(listener).toHaveBeenLastCalledWith(
        expect.objectContaining({ dualSearch: true }),
        'weather'
      )
      db.close()

      const reopened = openDatabase(file)
      const settings = new SettingsStore(reopened).get()
      expect(settings.searchEngine).toBe('brave')
      expect(settings.dualSearch).toBe(true)
      expect(settings.weather.place.name).toBe('Kadıköy, İstanbul')
      reopened.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('rejects invalid values and changes nothing', () => {
    const store = new SettingsStore(memoryDb())
    const listener = vi.fn()
    store.subscribe(listener)
    expect(store.set('searchEngine', 'yahoo')).toBe(false)
    expect(store.set('homepage', 'javascript:alert(1)')).toBe(false)
    expect(store.set('homepage', 'file:///C:/x')).toBe(false)
    expect(store.set('downloadDirectory', 'relative\\folder')).toBe(false)
    expect(store.set('dualSearch', 'yes')).toBe(false)
    expect(
      store.set('weather', { enabled: true, place: { name: '', latitude: 0, longitude: 0 } })
    ).toBe(false)
    expect(store.get()).toEqual(DEFAULT_SETTINGS)
    expect(listener).not.toHaveBeenCalled()
  })

  it('accepts null where it is a real value ("ask every time" for downloads)', () => {
    const store = new SettingsStore(memoryDb())
    const folder = process.platform === 'win32' ? 'C:\\Indirmeler' : '/tmp/indirmeler'
    expect(store.set('downloadDirectory', folder)).toBe(true)
    expect(store.set('downloadDirectory', null)).toBe(true)
    expect(store.get().downloadDirectory).toBeNull()
  })

  it('returns copies, so callers cannot change the stored settings', () => {
    const store = new SettingsStore(memoryDb())
    const copy = store.get()
    copy.weather.place.name = 'değişti'
    expect(store.get().weather.place.name).toBe('İstanbul')
  })

  it('falls back to the default for a damaged stored value and ignores unknown keys', () => {
    const db = memoryDb()
    const insert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)')
    insert.run('searchEngine', '"not-an-engine"')
    insert.run('homepage', '{broken json')
    insert.run('dualSearch', 'true')
    insert.run('futureSetting', '42')
    const settings = new SettingsStore(db).get()
    expect(settings.searchEngine).toBe(DEFAULT_SETTINGS.searchEngine)
    expect(settings.homepage).toBe(DEFAULT_SETTINGS.homepage)
    expect(settings.dualSearch).toBe(true)
    expect(settings).not.toHaveProperty('futureSetting')
  })
})

describe('setting rules', () => {
  it.each([
    ['homepage', 'https://www.example.com/'],
    ['homepage', 'http://127.0.0.1:8080/'],
    ['downloadDirectory', null],
    [
      'downloadDirectory',
      process.platform === 'win32' ? 'C:\\Users\\x\\Downloads' : '/home/x/Downloads'
    ],
    ['hideGoogleAi', false]
  ] as const)('accepts %s = %j', (key, value) => {
    expect(parseSetting(key, value)).toEqual({ ok: true, value })
  })

  it.each([
    ['homepage', 'https://user:pw@example.com/'],
    ['homepage', 'https://example.com/\nX'],
    ['homepage', 'a'.repeat(2049)],
    ['weather', { enabled: true, place: { name: 'x', latitude: 91, longitude: 0 } }],
    ['weather', { enabled: true, place: { name: 'x\u0000', latitude: 0, longitude: 0 } }]
  ] as const)('rejects %s = %j', (key, value) => {
    expect(parseSetting(key, value)).toEqual({ ok: false })
  })

  it('has a search URL for every engine', () => {
    expect(searchTemplateOf('startpage')).toContain('%s')
    expect(searchTemplateOf('duckduckgo')).toBe('https://duckduckgo.com/?q=%s')
  })
})

describe('fast download setting', () => {
  it('is off by default and only takes true / false', () => {
    expect(DEFAULT_SETTINGS.parallelDownloads).toBe(false)
    const store = new SettingsStore(memoryDb())
    expect(store.set('parallelDownloads', true)).toBe(true)
    expect(store.get().parallelDownloads).toBe(true)
    expect(store.set('parallelDownloads', 'yes')).toBe(false)
  })
})
