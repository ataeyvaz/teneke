import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../../src/shared/settings'
import { openDatabase } from '../../src/main/storage/database'
import { HistoryStore } from '../../src/main/history/HistoryStore'
import {
  cleanTitle,
  historyCutoff,
  isFragmentChange,
  isRecordable,
  likePattern,
  MAX_HISTORY_TITLE_LENGTH,
  MAX_HISTORY_URL_LENGTH,
  SAME_VISIT_MS,
  typedForm
} from '../../src/main/history/history-policy'
import { historyIdArgs, historyListArgs, historyOpenArgs } from '../../src/main/ipc/schemas'
import { parseSetting } from '../../src/main/settings/settings-schema'
import { shortcutOf } from '../../src/main/app/shortcuts'
import { dayLabel, groupByDay, hostLabel, timeLabel } from '../../src/renderer/src/lib/history'

const DAY = 24 * 60 * 60 * 1000

/** A store over a fresh in-memory database, with a clock the test moves. */
function setup(): { store: HistoryStore; clock: { now: number } } {
  const clock = { now: Date.UTC(2026, 10, 15, 12, 0, 0) }
  return { store: new HistoryStore(openDatabase(':memory:'), () => clock.now), clock }
}

describe('history policy', () => {
  it('records websites only', () => {
    expect(isRecordable('https://example.com/a')).toBe(true)
    expect(isRecordable('http://127.0.0.1:5000/')).toBe(true)
    for (const url of [
      'about:blank',
      'app://ui/index.html',
      'file:///C:/x.html',
      'chrome-error://chromewebdata/',
      'data:text/html,x',
      'https://user:secret@example.com/',
      'nonsense',
      `https://example.com/${'a'.repeat(MAX_HISTORY_URL_LENGTH)}`
    ]) {
      expect(isRecordable(url)).toBe(false)
    }
  })

  it('a jump to a #section of the same page is not a new visit', () => {
    expect(isFragmentChange('https://a.example/p', 'https://a.example/p#x')).toBe(true)
    expect(isFragmentChange('https://a.example/p#x', 'https://a.example/p#y')).toBe(true)
    expect(isFragmentChange('https://a.example/p', 'https://a.example/q')).toBe(false)
    expect(isFragmentChange('https://a.example/p', 'https://a.example/p')).toBe(false)
    expect(isFragmentChange(null, 'https://a.example/p#x')).toBe(false)
  })

  it('cleans titles', () => {
    expect(cleanTitle('  Merhaba\n\tdünya  ')).toBe('Merhaba dünya')
    expect(cleanTitle('x'.repeat(MAX_HISTORY_TITLE_LENGTH + 10))).toHaveLength(
      MAX_HISTORY_TITLE_LENGTH
    )
  })

  it('keeps visits for the chosen number of days (0 = until deleted)', () => {
    expect(historyCutoff(90, 100 * DAY)).toBe(10 * DAY)
    expect(historyCutoff(0, 100 * DAY)).toBeNull()
  })

  it('treats %, _ and \\ in a search as plain characters', () => {
    expect(likePattern('50%_a\\b')).toBe('%50\\%\\_a\\\\b%')
  })

  it('knows the typed form of an address', () => {
    expect(typedForm('https://www.example.com/a')).toBe('example.com/a')
    expect(typedForm('http://example.com/')).toBe('example.com/')
  })
})

describe('HistoryStore', () => {
  it('records visits newest first, with their titles', () => {
    const { store, clock } = setup()
    const first = store.addVisit('https://a.example/', 'A')
    clock.now += SAME_VISIT_MS + 1
    const second = store.addVisit('https://b.example/', '')
    expect(first).not.toBeNull()
    expect(second).not.toBeNull()
    store.setTitle(second ?? 0, '  B sayfası ')
    const { entries, more, next } = store.list('', null, 10)
    expect(entries.map((entry) => [entry.url, entry.title])).toEqual([
      ['https://b.example/', 'B sayfası'],
      ['https://a.example/', 'A']
    ])
    expect(more).toBe(false)
    expect(next).toBeNull()
  })

  it('does not record pages that are not websites', () => {
    const { store } = setup()
    expect(store.addVisit('about:blank', '')).toBeNull()
    expect(store.addVisit('file:///C:/secret.txt', 'secret')).toBeNull()
    expect(store.list('', null, 10).entries).toEqual([])
  })

  it('a reload soon after does not add another visit; later it does', () => {
    const { store, clock } = setup()
    const id = store.addVisit('https://a.example/', 'A')
    clock.now += 1000
    expect(store.addVisit('https://a.example/', 'A yeni')).toBe(id)
    expect(store.list('', null, 10).entries).toHaveLength(1)
    expect(store.list('', null, 10).entries[0]?.title).toBe('A yeni')
    clock.now += SAME_VISIT_MS + 1
    expect(store.addVisit('https://a.example/', 'A')).not.toBe(id)
    expect(store.list('', null, 10).entries).toHaveLength(2)
  })

  it('lists in pages that continue exactly where the last one ended', () => {
    const { store, clock } = setup()
    for (let i = 0; i < 25; i++) {
      store.addVisit(`https://e${String(i)}.example/`, `Sayfa ${String(i)}`)
      // Some visits share a time: the id decides their order.
      if (i % 3 === 0) clock.now += 1000
    }
    const seen: string[] = []
    let page = store.list('', null, 10)
    seen.push(...page.entries.map((entry) => entry.url))
    while (page.next) {
      page = store.list('', page.next, 10)
      seen.push(...page.entries.map((entry) => entry.url))
    }
    expect(seen).toHaveLength(25)
    expect(new Set(seen).size).toBe(25)
    expect(seen[0]).toBe('https://e24.example/')
  })

  it('searches the address and the title', () => {
    const { store, clock } = setup()
    store.addVisit('https://kitap.example/', 'Roman listesi')
    clock.now += SAME_VISIT_MS + 1
    store.addVisit('https://haber.example/', 'Günün haberleri')
    clock.now += SAME_VISIT_MS + 1
    store.addVisit('https://x.example/100%25', '100% indirim')
    expect(store.list('roman', null, 10).entries.map((e) => e.url)).toEqual([
      'https://kitap.example/'
    ])
    expect(store.list('haber', null, 10).entries).toHaveLength(1)
    // "%" is a plain character, not "anything".
    expect(store.list('0%', null, 10).entries.map((e) => e.title)).toEqual(['100% indirim'])
    expect(store.list('yok', null, 10).entries).toEqual([])
  })

  it('opens, removes and clears by id', () => {
    const { store, clock } = setup()
    const a = store.addVisit('https://a.example/', 'A') ?? 0
    clock.now += SAME_VISIT_MS + 1
    store.addVisit('https://b.example/', 'B')
    expect(store.urlOf(a)).toBe('https://a.example/')
    expect(store.urlOf(9999)).toBeNull()
    expect(store.remove(a)).toBe(true)
    expect(store.remove(a)).toBe(false)
    expect(store.list('', null, 10).entries).toHaveLength(1)
    store.clear()
    expect(store.list('', null, 10).entries).toEqual([])
  })

  it('deletes visits older than the cutoff', () => {
    const { store, clock } = setup()
    store.addVisit('https://old.example/', 'eski')
    clock.now += 100 * DAY
    store.addVisit('https://new.example/', 'yeni')
    const cutoff = historyCutoff(90, clock.now) ?? 0
    expect(store.prune(cutoff)).toBe(1)
    expect(store.list('', null, 10).entries.map((e) => e.url)).toEqual(['https://new.example/'])
  })

  it('suggests what was typed: addresses that start with it first, then frequent ones', () => {
    const { store, clock } = setup()
    const visit = (url: string, title: string, times: number): void => {
      for (let i = 0; i < times; i++) {
        store.addVisit(url, title)
        clock.now += SAME_VISIT_MS + 1
      }
    }
    visit('https://www.github.com/', 'GitHub', 1)
    visit('https://blog.example/git-ipuclari', 'Git ipuçları', 5)
    visit('https://gitlab.com/', 'GitLab', 3)
    visit('https://haber.example/', 'Haber', 9)
    const urls = store.suggest('git', 10).map((match) => match.url)
    // Typed form starts with "git": gitlab (3 visits), github (1); then the blog.
    expect(urls).toEqual([
      'https://gitlab.com/',
      'https://www.github.com/',
      'https://blog.example/git-ipuclari'
    ])
    const [first] = store.suggest('gitlab', 10)
    expect(first?.visits).toBe(3)
    expect(store.urlOf(first?.id ?? 0)).toBe('https://gitlab.com/')
    expect(store.suggest('   ', 10)).toEqual([])
    expect(store.suggest('git', 1)).toHaveLength(1)
  })
})

describe('history IPC arguments, setting and shortcut', () => {
  it('accepts ids, a search text and a cursor only', () => {
    expect(historyIdArgs.safeParse([1]).success).toBe(true)
    expect(historyOpenArgs.safeParse([1, 'current']).success).toBe(true)
    expect(historyOpenArgs.safeParse([1, 'new-tab']).success).toBe(true)
    expect(historyListArgs.safeParse(['', null]).success).toBe(true)
    expect(historyListArgs.safeParse(['kuş', { visitedAt: 5, id: 3 }]).success).toBe(true)
    const bad: [{ safeParse: (value: unknown) => { success: boolean } }, unknown[]][] = [
      [historyIdArgs, [0]],
      [historyIdArgs, ['1']],
      [historyOpenArgs, [1, 'window']],
      [historyOpenArgs, ['https://example.com', 'current']],
      [historyListArgs, ['x'.repeat(201), null]],
      [historyListArgs, ['a\nb', null]],
      [historyListArgs, ['', { visitedAt: 5 }]],
      [historyListArgs, ['', { visitedAt: 5, id: 3, url: 'x' }]],
      [historyListArgs, ['']]
    ]
    for (const [schema, args] of bad) expect(schema.safeParse(args).success).toBe(false)
  })

  it('keeps 90 days by default; only the offered choices are accepted', () => {
    expect(DEFAULT_SETTINGS.historyDays).toBe(90)
    expect(parseSetting('historyDays', 0)).toEqual({ ok: true, value: 0 })
    expect(parseSetting('historyDays', 7)).toEqual({ ok: false })
    expect(DEFAULT_SETTINGS.searchSuggestions).toBe(true)
  })

  it('Ctrl+H opens the history', () => {
    expect(
      shortcutOf({
        type: 'keyDown',
        key: 'h',
        control: true,
        alt: false,
        shift: false,
        meta: false
      })
    ).toBe('history')
  })
})

describe('history page helpers', () => {
  const now = new Date(2026, 10, 15, 10, 0, 0).getTime()

  it('names the days', () => {
    expect(dayLabel(new Date(2026, 10, 15, 0, 5).getTime(), now)).toBe('Bugün')
    expect(dayLabel(new Date(2026, 10, 14, 23, 59).getTime(), now)).toBe('Dün')
    expect(dayLabel(new Date(2026, 10, 12, 9, 0).getTime(), now)).toBe('12 Kasım 2026 Perşembe')
  })

  it('shows the time and the site', () => {
    expect(timeLabel(new Date(2026, 10, 15, 9, 5).getTime())).toBe('09:05')
    expect(hostLabel('https://www.example.com/a?b')).toBe('example.com')
    expect(hostLabel('not a url')).toBe('not a url')
  })

  it('groups visits by day, keeping their order', () => {
    const visit = (
      id: number,
      at: Date
    ): { id: number; url: string; title: string; visitedAt: number } => ({
      id,
      url: `https://e${String(id)}.example/`,
      title: '',
      visitedAt: at.getTime()
    })
    const groups = groupByDay(
      [
        visit(3, new Date(2026, 10, 15, 9)),
        visit(2, new Date(2026, 10, 15, 8)),
        visit(1, new Date(2026, 10, 14, 8))
      ],
      now
    )
    expect(groups.map((group) => [group.label, group.entries.map((e) => e.id)])).toEqual([
      ['Bugün', [3, 2]],
      ['Dün', [1]]
    ])
  })
})
