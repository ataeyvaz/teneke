import { describe, expect, it } from 'vitest'
import {
  addressBarLabel,
  formatDisplayUrl,
  securityOf,
  siteOf,
  tabInitial,
  tabLabel,
  windowTitle
} from '../../src/renderer/src/lib/display'

describe('securityOf', () => {
  it('marks https secure, http insecure, everything else neutral', () => {
    expect(securityOf('https://example.com/')).toBe('secure')
    expect(securityOf('http://example.com/')).toBe('insecure')
    expect(securityOf('about:blank')).toBe('none')
    expect(securityOf('')).toBe('none')
    expect(securityOf('not a url')).toBe('none')
  })
})

describe('formatDisplayUrl', () => {
  it.each([
    ['https://example.com/', 'example.com'],
    ['https://example.com/a/b?x=1#top', 'example.com/a/b?x=1#top'],
    ['http://localhost:3000/', 'localhost:3000'],
    ['https://duckduckgo.com/?q=kedi', 'duckduckgo.com/?q=kedi'],
    ['about:blank', 'about:blank'],
    ['', '']
  ])('formats %s', (input, expected) => {
    expect(formatDisplayUrl(input)).toBe(expected)
  })
})

describe('siteOf', () => {
  it.each([
    ['https://www.example.com/a?b=1', 'example.com'],
    ['https://mail.google.com/', 'mail.google.com'],
    ['http://127.0.0.1:8080/x', '127.0.0.1:8080'],
    ['about:blank', ''],
    ['', ''],
    ['not a url', '']
  ])('%s -> %s', (input, expected) => {
    expect(siteOf(input)).toBe(expected)
  })
})

describe('addressBarLabel', () => {
  it('shows the site, never the page title', () => {
    expect(addressBarLabel('https://www.example.com/login?next=/')).toBe('example.com')
    expect(addressBarLabel('about:blank')).toBe('about:blank')
    expect(addressBarLabel('')).toBe('')
  })
})

describe('tabLabel', () => {
  it('prefers the title, then the site, then "Yeni sekme"', () => {
    expect(tabLabel(' Example Domain ', 'https://example.com/')).toBe('Example Domain')
    expect(tabLabel('', 'https://www.example.com/')).toBe('example.com')
    expect(tabLabel('', '')).toBe('Yeni sekme')
  })
})

describe('tabInitial', () => {
  it('uses the first letter of the site, upper-cased the Turkish way', () => {
    expect(tabInitial('https://www.youtube.com/')).toBe('Y')
    expect(tabInitial('https://ilan.example/')).toBe('İ')
    // Non-ASCII domains stay in their punycode form (anti look-alike), so the
    // letter comes from "xn--...".
    expect(tabInitial('https://çiçek.example/')).toBe('X')
    expect(siteOf('https://çiçek.example/')).toMatch(/^xn--/)
    expect(tabInitial('about:blank')).toBe('•')
  })
})

describe('windowTitle', () => {
  it('appends the app name, or shows just the app name without a title', () => {
    expect(windowTitle('Example Domain')).toBe('Example Domain — Teneke')
    expect(windowTitle('  ')).toBe('Teneke')
  })
})
