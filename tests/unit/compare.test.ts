import { describe, expect, it } from 'vitest'
import {
  buildCompareReport,
  buildEngineReport,
  countCookies,
  normalizeResultUrl,
  parseExtraction,
  queryOf,
  siteOfHost,
  thirdPartySites,
  type EngineInput
} from '../../src/main/compare/compare'
import { extractionScript, GOOGLE_EXTRACT } from '../../src/main/compare/extract'
import type { RawExtraction } from '../../src/main/compare/extract'

const extraction = (
  results: RawExtraction['results'],
  resources: string[] = []
): RawExtraction => ({
  captcha: false,
  results,
  timing: { firstPaint: 100, domReady: 200, load: 300 },
  resources
})

const r = (href: string, title = 't', sponsored = false): RawExtraction['results'][number] => ({
  href,
  title,
  sponsored
})

function input(overrides: Partial<EngineInput>): EngineInput {
  return {
    engine: 'left',
    name: 'DuckDuckGo',
    pageUrl: 'https://duckduckgo.com/?q=kahve',
    isSearchPage: true,
    extraction: extraction([]),
    cookieDomains: [],
    ...overrides
  }
}

describe('siteOfHost', () => {
  it.each([
    ['www.trendyol.com', 'trendyol.com'],
    ['a.b.example.org', 'example.org'],
    ['www.mediamarkt.com.tr', 'mediamarkt.com.tr'],
    ['shop.example.co.uk', 'example.co.uk'],
    ['example.de', 'example.de'],
    ['127.0.0.1', '127.0.0.1']
  ])('%s -> %s', (host, site) => {
    expect(siteOfHost(host)).toBe(site)
  })
})

describe('normalizeResultUrl', () => {
  it('cleans addresses so the same page matches on both engines', () => {
    expect(normalizeResultUrl('https://www.Trendyol.com/kahve/?utm_source=x&a=1#top')).toEqual({
      url: 'trendyol.com/kahve?a=1',
      site: 'trendyol.com'
    })
    expect(normalizeResultUrl('http://trendyol.com/kahve')?.url).toBe('trendyol.com/kahve')
  })

  it('unwraps the engines’ redirect links', () => {
    expect(
      normalizeResultUrl('https://www.google.com/url?q=https://karaca.com/kahve/&sa=U')?.url
    ).toBe('karaca.com/kahve')
    expect(
      normalizeResultUrl(
        'https://duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.hepsiburada.com%2Fkahve&rut=x'
      )?.url
    ).toBe('hepsiburada.com/kahve')
  })

  it.each([
    'javascript:alert(1)',
    'file:///C:/x',
    'data:text/html,hi',
    'https://user:pw@evil.example/',
    'not a url'
  ])('rejects %s', (href) => {
    expect(normalizeResultUrl(href)).toBeNull()
  })
})

describe('parseExtraction', () => {
  it('accepts well-formed data', () => {
    expect(parseExtraction(extraction([r('https://a.com/')]))).not.toBeNull()
  })

  it.each([
    ['nothing', null],
    ['a string', 'x'],
    ['too long titles', extraction([r('https://a.com/', 'x'.repeat(301))])],
    ['too many results', extraction(Array.from({ length: 51 }, () => r('https://a.com/')))],
    [
      'a negative time',
      { ...extraction([]), timing: { firstPaint: -1, domReady: null, load: null } }
    ],
    ['a non-boolean flag', { ...extraction([]), captcha: 'no' }]
  ])('rejects %s', (_label, raw) => {
    expect(parseExtraction(raw)).toBeNull()
  })
})

describe('privacy helpers', () => {
  it('lists the other sites a page loaded from', () => {
    expect(
      thirdPartySites('https://www.google.com/search?q=a', [
        'https://www.gstatic.com/x.js',
        'https://apis.google.com/y.js',
        'https://fonts.gstatic.com/z.woff',
        'https://ad.doubleclick.net/p',
        'data:image/png;base64,AA'
      ])
    ).toEqual(['doubleclick.net', 'gstatic.com'])
  })

  it('counts first- and third-party cookies', () => {
    expect(
      countCookies(
        ['.google.com', 'www.google.com', '.doubleclick.net', '.other.com'],
        'google.com',
        ['doubleclick.net']
      )
    ).toEqual({ firstParty: 2, thirdParty: 1 })
  })
})

describe('buildEngineReport', () => {
  it('ranks organic results, counts ads separately and skips the engine’s own links', () => {
    const report = buildEngineReport(
      input({
        extraction: extraction([
          r('https://ads.example/x', 'Ad', true),
          r('https://duckduckgo.com/settings', 'internal'),
          r('https://www.trendyol.com/kahve', 'Trendyol'),
          r('https://trendyol.com/kahve/', 'duplicate'),
          r('https://karaca.com/', 'Karaca')
        ])
      })
    )
    expect(report.status).toBe('ok')
    expect(report.results.map((e) => [e.rank, e.site])).toEqual([
      [1, 'trendyol.com'],
      [2, 'karaca.com']
    ])
    expect(report.ads).toEqual({ count: 1, sites: ['ads.example'], firstOrganicPosition: 3 })
  })

  it('reports CAPTCHA, unreadable and wrong pages instead of guessing', () => {
    expect(
      buildEngineReport(input({ extraction: { ...extraction([]), captcha: true } })).status
    ).toBe('captcha')
    expect(buildEngineReport(input({ extraction: extraction([]) })).status).toBe('unreadable')
    expect(buildEngineReport(input({ extraction: null })).status).toBe('unreadable')
    expect(buildEngineReport(input({ isSearchPage: false })).status).toBe('not-search')
  })
})

describe('buildCompareReport', () => {
  const left = buildEngineReport(
    input({
      extraction: extraction([
        r('https://a.com/1', 'A1'),
        r('https://b.com/', 'B'),
        r('https://c.com/', 'C'),
        r('https://d.com/', 'D')
      ])
    })
  )
  const right = buildEngineReport(
    input({
      engine: 'right',
      name: 'Google',
      pageUrl: 'https://www.google.com/search?q=kahve',
      extraction: extraction([
        r('https://ad.com/', 'Ad', true),
        r('https://d.com/', 'D'),
        r('https://x.com/', 'X'),
        r('https://y.com/', 'Y'),
        r('https://a.com/1', 'A1')
      ])
    })
  )
  const report = buildCompareReport('kahve', left, right, new Date('2026-11-12T12:00:00Z'))

  it('finds common results with both ranks and the ones only one engine has', () => {
    expect(report.common.map((e) => [e.site, e.leftRank, e.rightRank])).toEqual([
      ['a.com', 1, 4],
      ['d.com', 4, 1]
    ])
    expect(report.onlyLeft.map((e) => e.site)).toEqual(['b.com', 'c.com'])
    expect(report.onlyRight.map((e) => e.site)).toEqual(['x.com', 'y.com'])
    expect(report.overlapPercent).toBe(50)
    expect(report.createdAt).toBe('2026-11-12T12:00:00.000Z')
  })

  it('explains possible reasons, never claiming to know the ranking', () => {
    const text = report.possibleReasons.join('\n')
    expect(text).toContain('sırası farklı')
    expect(text).toContain('Reklam sayısı farklı')
    expect(text).not.toMatch(/kesinlikle|çünkü Google/i)
  })
})

describe('queryOf', () => {
  it('reads the search words from the result page address', () => {
    expect(queryOf('https://duckduckgo.com/?q=kahve+makinesi&ia=web')).toBe('kahve makinesi')
    expect(queryOf('not a url')).toBe('')
  })
})

describe('extractionScript', () => {
  it('only embeds the fixed configuration as data', () => {
    const script = extractionScript(GOOGLE_EXTRACT)
    expect(script.startsWith('(function extractInPage(')).toBe(true)
    expect(script).toContain(JSON.stringify(GOOGLE_EXTRACT))
  })
})
