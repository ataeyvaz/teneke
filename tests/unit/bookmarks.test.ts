import { describe, expect, it, vi } from 'vitest'
import { MAX_BOOKMARKS, MAX_BOOKMARK_TITLE_LENGTH } from '../../src/shared/bookmarks'
import { DEFAULT_SETTINGS } from '../../src/shared/settings'
import { openDatabase } from '../../src/main/storage/database'
import { BookmarkStore } from '../../src/main/bookmarks/BookmarkStore'
import {
  bookmarkIdArgs,
  bookmarkMoveArgs,
  bookmarkOpenArgs,
  bookmarkRenameArgs
} from '../../src/main/ipc/schemas'
import { parseSetting } from '../../src/main/settings/settings-schema'
import { shortcutOf, type ShortcutInput } from '../../src/main/app/shortcuts'

const store = (): BookmarkStore => new BookmarkStore(openDatabase(':memory:'), () => 1000)
const urls = (bookmarks: BookmarkStore): string[] => bookmarks.list().map((entry) => entry.url)

describe('BookmarkStore', () => {
  it('adds pages at the end, once each, websites only', () => {
    const bookmarks = store()
    const a = bookmarks.add('https://a.example/', 'A sayfası')
    bookmarks.add('https://b.example/x', '')
    expect(bookmarks.add('https://a.example/', 'başka ad')).toEqual(a)
    expect(bookmarks.add('file:///C:/x.txt', 'dosya')).toBeNull()
    expect(bookmarks.add('about:blank', '')).toBeNull()
    expect(bookmarks.list()).toEqual([
      { id: a?.id, url: 'https://a.example/', title: 'A sayfası', folder: [] },
      // Without a title the address names it.
      {
        id: expect.any(Number) as number,
        url: 'https://b.example/x',
        title: 'b.example/x',
        folder: []
      }
    ])
  })

  it('the star toggles: bookmarked, then not', () => {
    const bookmarks = store()
    expect(bookmarks.toggle('https://a.example/', 'A')).toBe(true)
    expect(bookmarks.find('https://a.example/')?.title).toBe('A')
    expect(bookmarks.toggle('https://a.example/', 'A')).toBe(false)
    expect(bookmarks.list()).toEqual([])
    // Not a website: nothing to bookmark.
    expect(bookmarks.toggle('app://ui/index.html', '')).toBe(false)
  })

  it('renames (never to an empty name), removes and finds by id', () => {
    const bookmarks = store()
    const { id } = bookmarks.add('https://a.example/', 'A') ?? { id: 0 }
    expect(bookmarks.rename(id, '  Yeni\nad ')).toBe(true)
    expect(bookmarks.list()[0]?.title).toBe('Yeni ad')
    expect(bookmarks.rename(id, '   ')).toBe(false)
    expect(bookmarks.rename(9999, 'x')).toBe(false)
    expect(bookmarks.urlOf(id)).toBe('https://a.example/')
    expect(bookmarks.urlOf(9999)).toBeNull()
    expect(bookmarks.remove(id)).toBe(true)
    expect(bookmarks.remove(id)).toBe(false)
  })

  it('moves a bookmark to another place in the order', () => {
    const bookmarks = store()
    for (const name of ['a', 'b', 'c', 'd']) bookmarks.add(`https://${name}.example/`, name)
    const idOf = (name: string): number => bookmarks.find(`https://${name}.example/`)?.id ?? 0
    expect(bookmarks.move(idOf('d'), 0)).toBe(true)
    expect(urls(bookmarks)).toEqual([
      'https://d.example/',
      'https://a.example/',
      'https://b.example/',
      'https://c.example/'
    ])
    expect(bookmarks.move(idOf('d'), 99)).toBe(true)
    expect(urls(bookmarks).at(-1)).toBe('https://d.example/')
    expect(bookmarks.move(9999, 0)).toBe(false)
    // A new bookmark still goes to the end.
    bookmarks.add('https://e.example/', 'e')
    expect(urls(bookmarks).at(-1)).toBe('https://e.example/')
  })

  it('tells the windows about every change, with the new list', () => {
    const bookmarks = store()
    const listener = vi.fn()
    const stop = bookmarks.subscribe(listener)
    const { id } = bookmarks.add('https://a.example/', 'A') ?? { id: 0 }
    bookmarks.rename(id, 'B')
    bookmarks.remove(id)
    expect(listener).toHaveBeenCalledTimes(3)
    expect(listener).toHaveBeenLastCalledWith([])
    stop()
    bookmarks.add('https://a.example/', 'A')
    expect(listener).toHaveBeenCalledTimes(3)
  })

  it('suggests bookmarks whose address starts with what was typed first', () => {
    const bookmarks = store()
    bookmarks.add('https://blog.example/github-ipuclari', 'GitHub ipuçları')
    bookmarks.add('https://github.com/', 'GitHub')
    expect(bookmarks.suggest('git', 5).map((entry) => entry.url)).toEqual([
      'https://github.com/',
      'https://blog.example/github-ipuclari'
    ])
    expect(bookmarks.suggest('', 5)).toEqual([])
    expect(bookmarks.suggest('yok', 5)).toEqual([])
  })
})

describe('bookmark IPC arguments, setting and shortcuts', () => {
  it('accepts ids, positions and names only', () => {
    expect(bookmarkIdArgs.safeParse([1]).success).toBe(true)
    expect(bookmarkOpenArgs.safeParse([1, 'new-tab']).success).toBe(true)
    expect(bookmarkMoveArgs.safeParse([1, 0]).success).toBe(true)
    expect(bookmarkRenameArgs.safeParse([1, 'Ad']).success).toBe(true)
    const bad: [{ safeParse: (value: unknown) => { success: boolean } }, unknown[]][] = [
      [bookmarkIdArgs, [0]],
      [bookmarkOpenArgs, [1, 'window']],
      [bookmarkOpenArgs, ['https://example.com/', 'current']],
      [bookmarkMoveArgs, [1, -1]],
      [bookmarkMoveArgs, [1, MAX_BOOKMARKS + 1]],
      [bookmarkRenameArgs, [1, '']],
      [bookmarkRenameArgs, [1, 'a\nb']],
      [bookmarkRenameArgs, [1, 'x'.repeat(MAX_BOOKMARK_TITLE_LENGTH + 1)]]
    ]
    for (const [schema, args] of bad) expect(schema.safeParse(args).success).toBe(false)
  })

  it('shows the bar on new tabs only by default', () => {
    expect(DEFAULT_SETTINGS.bookmarkBar).toBe('new-tab')
    expect(parseSetting('bookmarkBar', 'always')).toEqual({ ok: true, value: 'always' })
    expect(parseSetting('bookmarkBar', 'sometimes')).toEqual({ ok: false })
  })

  it('Ctrl+D, Ctrl+Shift+O and Ctrl+Shift+B', () => {
    const press = (key: string, mods: Partial<ShortcutInput>): ReturnType<typeof shortcutOf> =>
      shortcutOf({
        type: 'keyDown',
        key,
        control: false,
        alt: false,
        shift: false,
        meta: false,
        ...mods
      })
    expect(press('d', { control: true })).toBe('bookmark')
    expect(press('O', { control: true, shift: true })).toBe('bookmarks')
    expect(press('B', { control: true, shift: true })).toBe('bookmarkBar')
    // Alt+D still goes to the address bar.
    expect(press('d', { alt: true })).toBe('focusAddress')
  })
})
