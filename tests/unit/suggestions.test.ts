import { describe, expect, it } from 'vitest'
import { SEARCH_ENGINES } from '../../src/shared/settings'
import {
  combineSuggestions,
  engineHasSuggestions,
  MAX_BOOKMARK_SUGGESTIONS,
  MAX_HISTORY_SUGGESTIONS,
  MAX_SEARCH_SUGGESTIONS,
  MAX_SUGGEST_INPUT,
  maySendToEngine,
  parseSuggestions,
  suggestUrl
} from '../../src/main/history/suggestions'
import { suggestArgs } from '../../src/main/ipc/schemas'

const visit = (
  id: number
): { id: number; url: string; title: string; visits: number; lastVisit: number } => ({
  id,
  url: `https://e${String(id)}.example/`,
  title: `Sayfa ${String(id)}`,
  visits: 1,
  lastVisit: id
})

describe('suggestUrl', () => {
  it('builds the engines’ addresses with the typed text encoded', () => {
    expect(suggestUrl('duckduckgo', 'kuş & kedi')).toBe(
      'https://duckduckgo.com/ac/?q=ku%C5%9F%20%26%20kedi&type=list&kl=tr-tr'
    )
    expect(suggestUrl('google', 'kuş')).toBe(
      'https://suggestqueries.google.com/complete/search?client=firefox&hl=tr&q=ku%C5%9F'
    )
    expect(suggestUrl('brave', 'a/b?c')).toBe('https://search.brave.com/api/suggest?q=a%2Fb%3Fc')
  })

  it('has nothing for engines without a working public endpoint', () => {
    expect(suggestUrl('bing', 'kuş')).toBeNull()
    expect(suggestUrl('startpage', 'kuş')).toBeNull()
    const supported = SEARCH_ENGINES.filter((engine) => engineHasSuggestions(engine.id))
    expect(supported.map((engine) => engine.id)).toEqual(['duckduckgo', 'google', 'brave'])
  })
})

describe('parseSuggestions', () => {
  it('reads the OpenSearch answer', () => {
    expect(parseSuggestions(['kuş', ['kuşadası', 'kuş sesi']])).toEqual(['kuşadası', 'kuş sesi'])
    // Google adds more fields after the list.
    expect(parseSuggestions(['kuş', ['kuşburnu'], [], { x: 1 }])).toEqual(['kuşburnu'])
  })

  it('cleans and de-duplicates; skips what is not text', () => {
    expect(parseSuggestions(['q', ['  a\nb  ', 'a b', 42, '', null, 'c']])).toEqual(['a b', 'c'])
    expect(parseSuggestions(['q', ['x'.repeat(MAX_SUGGEST_INPUT + 1)]])).toEqual([])
  })

  it('anything else is no suggestions', () => {
    for (const raw of [null, {}, 'kuş', ['kuş'], ['kuş', 'nope'], [1, ['a']]]) {
      expect(parseSuggestions(raw)).toEqual([])
    }
  })
})

describe('maySendToEngine', () => {
  it('sends ordinary typing', () => {
    expect(maySendToEngine('kuş')).toBe(true)
    expect(maySendToEngine('example.com')).toBe(true)
  })

  it('never sends full addresses, empty or very long text', () => {
    expect(maySendToEngine('https://bank.example/reset?token=secret')).toBe(false)
    expect(maySendToEngine('mailto:a@b.example')).toBe(false)
    expect(maySendToEngine('   ')).toBe(false)
    expect(maySendToEngine('x'.repeat(MAX_SUGGEST_INPUT + 1))).toBe(false)
  })
})

describe('combineSuggestions', () => {
  it('lists visits first, then searches', () => {
    expect(combineSuggestions('ku', [], [visit(1)], ['kuş', 'kuşadası'])).toEqual([
      { kind: 'history', id: 1, url: 'https://e1.example/', title: 'Sayfa 1' },
      { kind: 'search', text: 'kuş' },
      { kind: 'search', text: 'kuşadası' }
    ])
  })

  it('leaves out a search that is exactly what was typed', () => {
    expect(combineSuggestions(' Kuş ', [], [], ['kuş', 'kuş sesi'])).toEqual([
      { kind: 'search', text: 'kuş sesi' }
    ])
  })

  it('puts bookmarks first and does not repeat their addresses as visits', () => {
    const bookmark = { id: 7, url: 'https://e1.example/', title: 'Yer imi', folder: [] }
    expect(combineSuggestions('e', [bookmark], [visit(1), visit(2)], [])).toEqual([
      { kind: 'bookmark', id: 7, url: 'https://e1.example/', title: 'Yer imi' },
      { kind: 'history', id: 2, url: 'https://e2.example/', title: 'Sayfa 2' }
    ])
    const many = Array.from({ length: 9 }, (_v, i) => ({
      ...bookmark,
      id: i + 1,
      url: `https://b${String(i)}.example/`
    }))
    expect(
      combineSuggestions('b', many, [], []).filter((item) => item.kind === 'bookmark')
    ).toHaveLength(MAX_BOOKMARK_SUGGESTIONS)
  })

  it('keeps each part within its limit', () => {
    const many = combineSuggestions(
      'a',
      [],
      Array.from({ length: 9 }, (_v, i) => visit(i + 1)),
      Array.from({ length: 9 }, (_v, i) => `a${String(i)}`)
    )
    expect(many.filter((item) => item.kind === 'history')).toHaveLength(MAX_HISTORY_SUGGESTIONS)
    expect(many.filter((item) => item.kind === 'search')).toHaveLength(MAX_SEARCH_SUGGESTIONS)
  })
})

describe('suggestArgs', () => {
  it('accepts typed text only', () => {
    expect(suggestArgs.safeParse(['']).success).toBe(true)
    expect(suggestArgs.safeParse(['kuş']).success).toBe(true)
    expect(suggestArgs.safeParse(['a\nb']).success).toBe(false)
    expect(suggestArgs.safeParse(['x'.repeat(2049)]).success).toBe(false)
    expect(suggestArgs.safeParse([1]).success).toBe(false)
    expect(suggestArgs.safeParse(['a', 'b']).success).toBe(false)
  })
})
