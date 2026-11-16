import { describe, expect, it, vi } from 'vitest'
import { MAX_READING_ENTRIES } from '../../src/shared/reading-list'
import { openDatabase } from '../../src/main/storage/database'
import { ReadingListStore } from '../../src/main/reading/ReadingListStore'
import { readingIdArgs, readingOpenArgs, readingSetReadArgs } from '../../src/main/ipc/schemas'
import { addedLabel, splitReading, unreadBadge } from '../../src/renderer/src/lib/reading-list'

function store(): { list: ReadingListStore; tick: (ms: number) => void } {
  let time = 1_000
  const list = new ReadingListStore(openDatabase(':memory:'), () => time)
  return {
    list,
    tick: (ms) => {
      time += ms
    }
  }
}

describe('ReadingListStore', () => {
  it('adds websites newest first, once each; adding again moves it up as unread', () => {
    const { list, tick } = store()
    expect(list.add('https://a.example/', 'A yazısı')).toBe(true)
    tick(10)
    expect(list.add('https://b.example/x', '')).toBe(true)
    expect(list.add('file:///C:/x.txt', 'dosya')).toBe(false)
    expect(list.add('about:blank', '')).toBe(false)
    expect(list.list().map((entry) => [entry.url, entry.title, entry.read])).toEqual([
      ['https://b.example/x', 'b.example/x', false],
      ['https://a.example/', 'A yazısı', false]
    ])
    const a = list.list()[1]
    if (!a) throw new Error('missing')
    list.setRead(a.id, true)
    tick(10)
    list.add('https://a.example/', 'A yazısı (yeni)')
    expect(list.list()[0]).toMatchObject({
      url: 'https://a.example/',
      title: 'A yazısı (yeni)',
      read: false
    })
    expect(list.list()).toHaveLength(2)
    expect(list.has('https://a.example/')).toBe(true)
  })

  it('marks read / unread, removes, clears the read ones and tells listeners', () => {
    const { list } = store()
    const listener = vi.fn()
    const unsubscribe = list.subscribe(listener)
    list.add('https://a.example/', 'A')
    list.add('https://b.example/', 'B')
    const [first, second] = list.list()
    if (!first || !second) throw new Error('missing')
    expect(list.setRead(first.id, true)).toBe(true)
    expect(list.urlOf(first.id)).toBe(first.url)
    expect(list.setRead(9999, true)).toBe(false)
    expect(list.clearRead()).toBe(1)
    expect(list.list().map((entry) => entry.id)).toEqual([second.id])
    expect(list.remove(second.id)).toBe(true)
    expect(list.remove(second.id)).toBe(false)
    expect(list.urlOf(second.id)).toBeNull()
    expect(listener).toHaveBeenCalledTimes(5)
    unsubscribe()
    list.add('https://c.example/', 'C')
    expect(listener).toHaveBeenCalledTimes(5)
  })

  it(`holds at most ${String(MAX_READING_ENTRIES)} pages`, () => {
    const db = openDatabase(':memory:')
    const insert = db.prepare('INSERT INTO reading_list (url, title, added_at) VALUES (?, ?, ?)')
    for (let i = 0; i < MAX_READING_ENTRIES; i++)
      insert.run(`https://e.example/${String(i)}`, '', i)
    const list = new ReadingListStore(db, () => 1e9)
    expect(list.add('https://e.example/more', '')).toBe(false)
    // One already on the list can still move up.
    expect(list.add('https://e.example/0', '')).toBe(true)
    expect(list.list()[0]?.url).toBe('https://e.example/0')
  })
})

describe('reading list IPC arguments', () => {
  it('ids, dispositions and read flags only', () => {
    expect(readingIdArgs.safeParse([3]).success).toBe(true)
    expect(readingIdArgs.safeParse([0]).success).toBe(false)
    expect(readingIdArgs.safeParse(['3']).success).toBe(false)
    expect(readingOpenArgs.safeParse([3, 'new-tab']).success).toBe(true)
    expect(readingOpenArgs.safeParse([3, 'window']).success).toBe(false)
    expect(readingSetReadArgs.safeParse([3, true]).success).toBe(true)
    expect(readingSetReadArgs.safeParse([3, 'yes']).success).toBe(false)
  })
})

describe('reading list display', () => {
  const entry = (id: number, read: boolean) => ({
    id,
    url: `https://e.example/${String(id)}`,
    title: '',
    addedAt: 0,
    read
  })

  it('splits, counts unread and words the date', () => {
    const entries = [entry(1, false), entry(2, true), entry(3, false)]
    expect(splitReading(entries).unread.map((e) => e.id)).toEqual([1, 3])
    expect(splitReading(entries).read.map((e) => e.id)).toEqual([2])
    expect(unreadBadge(entries)).toBe('2')
    expect(unreadBadge([entry(1, true)])).toBeNull()
    expect(unreadBadge(Array.from({ length: 120 }, (_, i) => entry(i + 1, false)))).toBe('99+')
    const now = new Date(2026, 10, 16, 15, 0).getTime()
    expect(addedLabel(new Date(2026, 10, 16, 9, 0).getTime(), now)).toBe('bugün eklendi')
    expect(addedLabel(new Date(2026, 10, 15, 23, 0).getTime(), now)).toBe('dün eklendi')
    expect(addedLabel(new Date(2026, 10, 12, 12, 0).getTime(), now)).toBe('4 gün önce eklendi')
    expect(addedLabel(new Date(2026, 9, 1, 12, 0).getTime(), now)).toContain('tarihinde eklendi')
  })
})
