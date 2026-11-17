import { afterEach, describe, expect, it } from 'vitest'
import { openDatabase, type Database } from '../../src/main/storage/database'
import { HistoryStore } from '../../src/main/history/HistoryStore'
import {
  MAX_PAGE_TEXT_LENGTH,
  fold,
  ftsQuery,
  pageTextFrom,
  snippetOf
} from '../../src/main/history/page-text'

describe('page text rules', () => {
  it('folds Turkish letters keeping positions', () => {
    expect(fold('Kombi BAKIMI İstanbul’da Şimdi')).toBe('kombi bakimi istanbul’da simdi')
    expect(fold('ğüşöçı').length).toBe('ğüşöçı'.length)
  })

  it('builds a safe FTS query: prefixes, all words, no syntax from the user', () => {
    expect(ftsQuery('kombi bakım')).toBe('"kombi"* AND "bakim"*')
    expect(ftsQuery('a "OR" NEAR(x)')).toBe('"or"* AND "near"*')
    expect(ftsQuery('  ')).toBeNull()
  })

  it('snippets show the page as written around the match', () => {
    const body = `${'x '.repeat(100)}Kombinin yıllık bakımı nasıl yapılır? ${'y '.repeat(100)}`
    const snippet = snippetOf(body, 'bakim')
    expect(snippet).toContain('yıllık bakımı nasıl')
    expect(snippet.startsWith('…')).toBe(true)
  })

  it('takes only real text from the page', () => {
    expect(pageTextFrom(42)).toBeNull()
    expect(pageTextFrom('short')).toBeNull()
    expect(pageTextFrom('a'.repeat(MAX_PAGE_TEXT_LENGTH * 2))).toHaveLength(MAX_PAGE_TEXT_LENGTH)
  })
})

let db: Database | null = null
afterEach(() => {
  db?.close()
  db = null
})

const ARTICLE = 'Kombinin yıllık bakımı nasıl yapılır? Petek temizliği ve basınç ayarı. '.repeat(3)

describe('HistoryStore page text', () => {
  it('keeps text only for addresses in the history, and finds it', () => {
    db = openDatabase(':memory:')
    const history = new HistoryStore(db)
    expect(history.savePageText('https://a.com/kombi', 'Kombi', ARTICLE)).toBe(false)
    const id = history.addVisit('https://a.com/kombi', 'Kombi rehberi') ?? 0
    expect(history.savePageText('https://a.com/kombi', 'Kombi rehberi', ARTICLE)).toBe(true)
    const [match] = history.searchText('petek basinc', 10)
    expect(match).toMatchObject({ id, url: 'https://a.com/kombi', title: 'Kombi rehberi' })
    expect(match?.snippet).toContain('Petek temizliği')
    expect(history.searchText('olmayan kelime', 10)).toEqual([])
  })

  it('the text leaves with the last visit: remove, fire button, retention, clear', () => {
    db = openDatabase(':memory:')
    let now = 1_000_000
    const history = new HistoryStore(db, () => now)
    const first = history.addVisit('https://a.com/k', 'K') ?? 0
    now += 60 * 60 * 1000
    const second = history.addVisit('https://b.com/', 'B') ?? 0
    now += 60 * 60 * 1000
    const third = history.addVisit('https://a.com/k', 'K') ?? 0
    history.savePageText('https://a.com/k', 'K', ARTICLE)
    history.savePageText('https://b.com/', 'B', ARTICLE)
    history.remove(first)
    expect(history.searchText('petek', 10)).toHaveLength(2)
    history.remove(third)
    expect(history.searchText('petek', 10).map((m) => m.url)).toEqual(['https://b.com/'])
    history.prune(now + 1)
    expect(history.searchText('petek', 10)).toEqual([])
    expect(second).toBeGreaterThan(0)

    history.addVisit('https://c.com/', 'C')
    history.savePageText('https://c.com/', 'C', ARTICLE)
    history.removeSince(0)
    expect(history.searchText('petek', 10)).toEqual([])
    history.addVisit('https://d.com/', 'D')
    history.savePageText('https://d.com/', 'D', ARTICLE)
    history.clear()
    expect(history.searchText('petek', 10)).toEqual([])
    expect(db.prepare('SELECT COUNT(*) AS n FROM page_text_index').get()).toEqual({ n: 0 })
  })

  it('a newer copy replaces the older one; clearPageText forgets all', () => {
    db = openDatabase(':memory:')
    const history = new HistoryStore(db)
    history.addVisit('https://a.com/', 'A')
    history.savePageText('https://a.com/', 'A', `${ARTICLE} eski`)
    history.savePageText('https://a.com/', 'A', `${ARTICLE} yepyeni`)
    expect(history.searchText('eski', 10)).toEqual([])
    expect(history.searchText('yepyeni', 10)).toHaveLength(1)
    history.clearPageText()
    expect(history.searchText('petek', 10)).toEqual([])
  })
})
