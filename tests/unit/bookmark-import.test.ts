// Taking bookmarks from Chrome / an HTML file, and bookmark folders
// (owner decision 2026-11-17: move from Chrome and keep following it).
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/storage/database'
import { BookmarkStore } from '../../src/main/bookmarks/BookmarkStore'
import { BookmarkImporter } from '../../src/main/bookmarks/BookmarkImporter'
import {
  MOBILE_FOLDER,
  OTHER_FOLDER,
  chromeBookmarksFrom,
  chromeBookmarksPath,
  htmlBookmarksFrom
} from '../../src/main/bookmarks/import-sources'
import { folderMenuTemplate } from '../../src/main/bookmarks/folder-menu'
import { bookmarkFolderArgs } from '../../src/main/ipc/schemas'
import { barItems, importMessage } from '../../src/renderer/src/lib/bookmarks'

const store = (): BookmarkStore => new BookmarkStore(openDatabase(':memory:'), () => 1000)

const url = (name: string, address: string, guid = name): Record<string, unknown> => ({
  type: 'url',
  name,
  url: address,
  guid
})
const folder = (name: string, children: unknown[]): Record<string, unknown> => ({
  type: 'folder',
  name,
  children
})
const chromeFile = (bar: unknown[], other: unknown[] = [], synced: unknown[] = []): string =>
  JSON.stringify({
    checksum: 'x',
    version: 1,
    roots: {
      bookmark_bar: folder('Yer işaretleri çubuğu', bar),
      other: folder('Diğer', other),
      synced: folder('Mobil', synced)
    }
  })

describe('chromeBookmarksFrom', () => {
  it('keeps the bar at the top level, folders as paths, Other and Mobile as folders', () => {
    const items = chromeBookmarksFrom(
      chromeFile(
        [
          url('Haber', 'https://haber.example/'),
          folder('İş', [
            url('Rapor', 'https://is.example/r'),
            folder('Eski', [url('Arşiv', 'https://arsiv.example/')])
          ])
        ],
        [url('Tarif', 'https://tarif.example/')],
        [url('Telefon', 'https://tel.example/')]
      )
    )
    expect(items).toEqual([
      { url: 'https://haber.example/', title: 'Haber', folder: [], key: 'Haber' },
      { url: 'https://is.example/r', title: 'Rapor', folder: ['İş'], key: 'Rapor' },
      { url: 'https://arsiv.example/', title: 'Arşiv', folder: ['İş', 'Eski'], key: 'Arşiv' },
      { url: 'https://tarif.example/', title: 'Tarif', folder: [OTHER_FOLDER], key: 'Tarif' },
      { url: 'https://tel.example/', title: 'Telefon', folder: [MOBILE_FOLDER], key: 'Telefon' }
    ])
  })

  it('refuses what is not a Chrome bookmarks file and skips broken entries', () => {
    expect(chromeBookmarksFrom('not json')).toBeNull()
    expect(chromeBookmarksFrom('{"a":1}')).toBeNull()
    const items = chromeBookmarksFrom(
      chromeFile([{ type: 'url', name: 'adres yok' }, 42, url('Tamam', 'https://ok.example/', '')])
    )
    expect(items).toEqual([
      { url: 'https://ok.example/', title: 'Tamam', folder: [], key: 'url:https://ok.example/' }
    ])
  })
})

describe('htmlBookmarksFrom', () => {
  it('reads an exported bookmarks file: the bar folder at the top level', () => {
    const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><H3 ADD_DATE="1" PERSONAL_TOOLBAR_FOLDER="true">Yer işareti çubuğu</H3>
    <DL><p>
        <DT><A HREF="https://a.example/?x=1&amp;y=2" ADD_DATE="1">A &amp; B</A>
        <DT><H3>Haberler</H3>
        <DL><p>
            <DT><A HREF="https://haber.example/">Haber &#304;stanbul</A>
        </DL><p>
    </DL><p>
    <DT><A HREF="https://diger.example/">Diğer</A>
    <DT><A HREF="javascript:alert(1)">kötü</A>
</DL><p>`
    expect(htmlBookmarksFrom(html)).toEqual([
      { url: 'https://a.example/?x=1&y=2', title: 'A & B', folder: [] },
      { url: 'https://haber.example/', title: 'Haber İstanbul', folder: ['Haberler'] },
      { url: 'https://diger.example/', title: 'Diğer', folder: [OTHER_FOLDER] },
      // Not a web address: BookmarkStore drops it.
      { url: 'javascript:alert(1)', title: 'kötü', folder: [OTHER_FOLDER] }
    ])
    expect(htmlBookmarksFrom('just text')).toBeNull()
  })
})

describe('chromeBookmarksPath', () => {
  const base = join('C:', 'Local')
  it('reads the profile used last, else Default; odd names are ignored', () => {
    const user = join(base, 'Google', 'Chrome', 'User Data')
    expect(chromeBookmarksPath(base, null)).toBe(join(user, 'Default', 'Bookmarks'))
    expect(chromeBookmarksPath(base, '{"profile":{"last_used":"Profile 2"}}')).toBe(
      join(user, 'Profile 2', 'Bookmarks')
    )
    expect(chromeBookmarksPath(base, '{"profile":{"last_used":"..\\\\..\\\\x"}}')).toBe(
      join(user, 'Default', 'Bookmarks')
    )
    expect(chromeBookmarksPath(base, 'broken')).toBe(join(user, 'Default', 'Bookmarks'))
  })
})

describe('BookmarkStore.importMany', () => {
  it('adds in order with folders, once per address, web pages only', () => {
    const bookmarks = store()
    bookmarks.add('https://var.example/', 'Zaten var')
    const result = bookmarks.importMany([
      { url: 'https://var.example/', title: 'tekrar', folder: [] },
      { url: 'https://a.example/', title: '  A\n', folder: ['İş', ' ', 'Eski'] },
      { url: 'chrome://settings', title: 'ayar', folder: [] },
      { url: 'https://b.example/', title: '', folder: [] }
    ])
    expect(result).toEqual({ added: 2, skipped: 2 })
    expect(
      bookmarks.list().map(({ url: address, title, folder: path }) => [address, title, path])
    ).toEqual([
      ['https://var.example/', 'Zaten var', []],
      ['https://a.example/', 'A', ['İş', 'Eski']],
      ['https://b.example/', 'b.example', []]
    ])
  })

  it('a bookmark taken from a source and deleted here does not come back', () => {
    const bookmarks = store()
    const items = [
      { url: 'https://a.example/', title: 'A', folder: [], key: 'g1' },
      { url: 'https://b.example/', title: 'B', folder: [], key: 'g2' }
    ]
    expect(bookmarks.importMany(items, 'chrome')).toEqual({ added: 2, skipped: 0 })
    const a = bookmarks.find('https://a.example/')
    expect(a).not.toBeNull()
    bookmarks.remove(a?.id ?? 0)
    const later = [...items, { url: 'https://c.example/', title: 'C', folder: ['Yeni'], key: 'g3' }]
    expect(bookmarks.importMany(later, 'chrome')).toEqual({ added: 1, skipped: 2 })
    expect(bookmarks.list().map((entry) => entry.url)).toEqual([
      'https://b.example/',
      'https://c.example/'
    ])
  })

  it('announces once for a whole import', () => {
    const bookmarks = store()
    let calls = 0
    bookmarks.subscribe(() => {
      calls++
    })
    bookmarks.importMany(
      Array.from({ length: 50 }, (_v, i) => ({
        url: `https://s${String(i)}.example/`,
        title: '',
        folder: []
      }))
    )
    expect(calls).toBe(1)
  })
})

describe('BookmarkImporter', () => {
  const files =
    (map: Record<string, string>) =>
    (path: string): Promise<string> => {
      const text = Object.entries(map).find(([end]) => path.endsWith(end))?.[1]
      if (text !== undefined) return Promise.resolve(text)
      return Promise.reject(Object.assign(new Error('missing'), { code: 'ENOENT' }))
    }

  it('takes Chrome bookmarks; a second run adds only the new ones', async () => {
    const bookmarks = store()
    let chrome = chromeFile([url('A', 'https://a.example/')])
    const importer = new BookmarkImporter({
      store: bookmarks,
      localAppData: 'C:\\Local',
      chooseHtmlFile: () => Promise.resolve(null),
      following: () => true,
      read: (path) => files({ [join('Default', 'Bookmarks')]: chrome })(path)
    })
    expect(await importer.fromChrome()).toEqual({ ok: true, added: 1, skipped: 0 })
    chrome = chromeFile([url('A', 'https://a.example/'), url('B', 'https://b.example/')])
    await importer.followAtStartup()
    expect(bookmarks.list().map((entry) => entry.url)).toEqual([
      'https://a.example/',
      'https://b.example/'
    ])
  })

  it('says so when Chrome is not there or its file is broken; a cancelled dialog does nothing', async () => {
    const make = (read: (path: string) => Promise<string>): BookmarkImporter =>
      new BookmarkImporter({
        store: store(),
        localAppData: 'C:\\Local',
        chooseHtmlFile: () => Promise.resolve(null),
        following: () => false,
        read
      })
    expect(await make(files({})).fromChrome()).toEqual({ ok: false, reason: 'not-found' })
    expect(await make(files({ [join('Default', 'Bookmarks')]: 'bozuk' })).fromChrome()).toEqual({
      ok: false,
      reason: 'unreadable'
    })
    expect(await make(files({})).fromHtmlFile(null)).toEqual({ ok: false, reason: 'canceled' })
  })
})

describe('bookmark folders', () => {
  const entries = [
    { id: 1, url: 'https://a.example/', title: 'A', folder: [] },
    { id: 2, url: 'https://b.example/', title: 'B', folder: ['İş'] },
    { id: 3, url: 'https://c.example/', title: 'C & D', folder: ['İş', 'Eski'] },
    { id: 4, url: 'https://d.example/', title: '', folder: ['Hobi'] },
    { id: 5, url: 'https://e.example/', title: 'E', folder: ['İş'] }
  ]

  it('the bar shows top-level bookmarks and each top folder once, in order', () => {
    expect(
      barItems(entries).map((item) =>
        item.kind === 'folder' ? `📁${item.name}` : item.bookmark.title
      )
    ).toEqual(['A', '📁İş', '📁Hobi'])
  })

  it('a folder menu lists its bookmarks and subfolders', () => {
    const opened: number[] = []
    const menu = folderMenuTemplate(entries, ['İş'], (id) => opened.push(id))
    expect(menu.map((item) => item.label)).toEqual(['B', '📁 Eski', 'E'])
    const sub = menu[1]?.submenu
    expect(Array.isArray(sub) ? sub.map((item) => item.label) : null).toEqual(['C && D'])
    menu[0]?.click?.({} as never, undefined, {})
    expect(opened).toEqual([2])
    expect(folderMenuTemplate(entries, [], () => undefined).map((item) => item.label)).toEqual([
      'A',
      '📁 İş',
      '📁 Hobi'
    ])
    expect(folderMenuTemplate(entries, ['Yok'], () => undefined)).toEqual([
      { label: '(boş)', enabled: false }
    ])
  })

  it('folder paths from the UI are checked', () => {
    expect(bookmarkFolderArgs.safeParse([['İş', 'Eski']]).success).toBe(true)
    // [] = the "»" menu of everything.
    expect(bookmarkFolderArgs.safeParse([[]]).success).toBe(true)
    expect(bookmarkFolderArgs.safeParse([['']]).success).toBe(false)
    expect(bookmarkFolderArgs.safeParse([['a\u0000b']]).success).toBe(false)
    expect(bookmarkFolderArgs.safeParse([Array.from({ length: 11 }, () => 'x')]).success).toBe(
      false
    )
  })

  it('import messages', () => {
    expect(importMessage({ ok: true, added: 3, skipped: 1 })).toBe('3 yer imi eklendi.')
    expect(importMessage({ ok: true, added: 0, skipped: 4 })).toContain('Yeni yer imi yok')
    expect(importMessage({ ok: false, reason: 'not-found' })).toContain('bulunamadı')
  })
})
