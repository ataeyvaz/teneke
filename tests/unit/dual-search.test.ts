import { describe, expect, it } from 'vitest'
import {
  DUAL_SEARCH_TEST_ENV,
  resolveDualSearchTemplates
} from '../../src/main/app/dual-search-config'
import { analyzeAddressInput, searchUrl } from '../../src/main/app/url-policy'
import { DUAL_SEARCH_TEMPLATES } from '../../src/shared/constants'

const SEARCH = 'https://search.example/?q=%s'

describe('analyzeAddressInput', () => {
  it('tells addresses from searches', () => {
    expect(analyzeAddressInput('example.com', SEARCH)).toEqual({
      kind: 'url',
      url: 'https://example.com/'
    })
    expect(analyzeAddressInput('  kedi resimleri ', SEARCH)).toEqual({
      kind: 'search',
      url: 'https://search.example/?q=kedi%20resimleri',
      query: 'kedi resimleri'
    })
  })

  it('treats dangerous schemes as searches, never as addresses', () => {
    expect(analyzeAddressInput('javascript:alert(1)', SEARCH).kind).toBe('search')
    expect(analyzeAddressInput('file:///C:/x', SEARCH).kind).toBe('search')
  })
})

describe('searchUrl', () => {
  it('encodes the query for each engine', () => {
    expect(searchUrl(DUAL_SEARCH_TEMPLATES.left, 'çay & simit')).toBe(
      'https://duckduckgo.com/?q=%C3%A7ay%20%26%20simit'
    )
    expect(searchUrl(DUAL_SEARCH_TEMPLATES.right, 'a/b?c')).toBe(
      'https://www.google.com/search?q=a%2Fb%3Fc&udm=14'
    )
  })
})

describe('resolveDualSearchTemplates', () => {
  const fake = JSON.stringify({
    left: 'http://127.0.0.1:5000/fake-ddg?q=%s',
    right: 'http://127.0.0.1:5000/fake-google?q=%s'
  })

  it('uses DuckDuckGo and Google by default', () => {
    expect(resolveDualSearchTemplates(false, {})).toEqual(DUAL_SEARCH_TEMPLATES)
  })

  it('lets offline tests point at local fake engines in development builds', () => {
    expect(resolveDualSearchTemplates(false, { [DUAL_SEARCH_TEST_ENV]: fake })).toEqual({
      left: 'http://127.0.0.1:5000/fake-ddg?q=%s',
      right: 'http://127.0.0.1:5000/fake-google?q=%s'
    })
  })

  it('ignores the test variable in installed (packaged) builds', () => {
    expect(resolveDualSearchTemplates(true, { [DUAL_SEARCH_TEST_ENV]: fake })).toEqual(
      DUAL_SEARCH_TEMPLATES
    )
  })

  it.each([
    ['not JSON', 'nope'],
    [
      'missing %s',
      JSON.stringify({ left: 'https://a.example/', right: 'https://b.example/?q=%s' })
    ],
    ['a file: URL', JSON.stringify({ left: 'file:///%s', right: 'https://b.example/?q=%s' })],
    ['javascript:', JSON.stringify({ left: 'javascript:%s', right: 'https://b.example/?q=%s' })]
  ])('falls back to the real engines for %s', (_label, raw) => {
    expect(resolveDualSearchTemplates(false, { [DUAL_SEARCH_TEST_ENV]: raw })).toEqual(
      DUAL_SEARCH_TEMPLATES
    )
  })
})
