import { describe, expect, it } from 'vitest'
import {
  addressCommand,
  commandAddressLabel,
  MAX_COMMAND_LENGTH
} from '../../src/shared/address-commands'
import { analyzeAddressBarInput, analyzeAddressInput } from '../../src/main/app/url-policy'

const go = (address: string): object => ({ kind: 'go', address })
const search = (query: string): object => ({ kind: 'search', query })

describe('addressCommand: going to a site', () => {
  it('opens a known site by its name', () => {
    expect(addressCommand('gmail adresine git')).toEqual(go('https://mail.google.com/'))
    expect(addressCommand('youtube sitesine git')).toEqual(go('https://www.youtube.com/'))
    expect(addressCommand('vikipedi sitesini aç')).toEqual(go('https://www.wikipedia.org/'))
    expect(addressCommand('go to gmail')).toEqual(go('https://mail.google.com/'))
  })

  it('accepts what dictation writes: capitals, a full stop, Turkish I, split names', () => {
    expect(addressCommand('Gmail adresine git.')).toEqual(go('https://mail.google.com/'))
    expect(addressCommand('Instagram adresine git')).toEqual(go('https://www.instagram.com/'))
    expect(addressCommand('İnstagram Adresine Git!')).toEqual(go('https://www.instagram.com/'))
    expect(addressCommand('You Tube adresine git')).toEqual(go('https://www.youtube.com/'))
    expect(addressCommand('stack overflow adresine git')).toEqual(go('https://stackoverflow.com/'))
    // A verb heard slightly wrong.
    expect(addressCommand('gmail adresine gid')).toEqual(go('https://mail.google.com/'))
  })

  it('knows a few other names for the built-in sites', () => {
    expect(addressCommand('twitter adresine git')).toEqual(go('https://x.com/'))
    expect(addressCommand('whatsapp adresine git')).toEqual(go('https://web.whatsapp.com/'))
    expect(addressCommand('hotmail adresine git')).toEqual(go('https://outlook.live.com/'))
  })

  it('completes an unknown single name with .com when it is clearly an address', () => {
    expect(addressCommand('google adresine git')).toEqual(go('google.com'))
    expect(addressCommand('çiçeksepeti adresine git')).toEqual(go('ciceksepeti.com'))
    expect(addressCommand('go to example')).toEqual(go('example.com'))
  })

  it('understands a dictated address', () => {
    expect(addressCommand('sahibinden nokta com adresine git')).toEqual(go('sahibinden.com'))
    expect(addressCommand('bbc nokta co nokta uk adresine git')).toEqual(go('bbc.co.uk'))
    expect(addressCommand('example.org adresine git')).toEqual(go('example.org'))
    expect(addressCommand('go to example dot org')).toEqual(go('example.org'))
  })

  it('does not guess an address from several unknown words', () => {
    expect(addressCommand('en iyi tarifler adresine git')).toBeNull()
  })

  it('short forms work for known sites and addresses only (they are everyday words)', () => {
    expect(addressCommand('youtube aç')).toEqual(go('https://www.youtube.com/'))
    expect(addressCommand('github git')).toEqual(go('https://github.com/'))
    expect(addressCommand("Gmail'e git")).toEqual(go('https://mail.google.com/'))
    expect(addressCommand('open github')).toEqual(go('https://github.com/'))
    expect(addressCommand('example.com aç')).toEqual(go('example.com'))
    expect(addressCommand('kapıyı aç')).toBeNull()
    expect(addressCommand('python git')).toBeNull()
    expect(addressCommand('open source')).toBeNull()
  })

  it("prefers the user's own start page sites", () => {
    const own = [{ name: 'Okul', url: 'https://okul.example/giris' }]
    expect(addressCommand('okul adresine git', own)).toEqual(go('https://okul.example/giris'))
    expect(addressCommand('okul aç', own)).toEqual(go('https://okul.example/giris'))
    const mine = [{ name: 'Gmail', url: 'https://mail.example/' }]
    expect(addressCommand('gmail aç', mine)).toEqual(go('https://mail.example/'))
  })
})

describe('addressCommand: searching', () => {
  it('searches for the words before "ara"', () => {
    expect(addressCommand('kuş ara')).toEqual(search('kuş'))
    expect(addressCommand('İstanbul hava durumu ara.')).toEqual(search('İstanbul hava durumu'))
    expect(addressCommand('en yakın nöbetçi eczane arat')).toEqual(
      search('en yakın nöbetçi eczane')
    )
    expect(addressCommand('kuş diye ara')).toEqual(search('kuş'))
    expect(addressCommand('search for birds')).toEqual(search('birds'))
  })

  it('keeps the words as they were said (case, Turkish letters)', () => {
    expect(addressCommand('Beşiktaş maç sonucu ara')).toEqual(search('Beşiktaş maç sonucu'))
  })

  it('a site name with "ara" is still a search, not a visit', () => {
    expect(addressCommand('youtube ara')).toEqual(search('youtube'))
    expect(addressCommand('example.com ara')).toEqual(search('example.com'))
  })
})

describe('addressCommand: everything else is left alone', () => {
  it.each([
    '',
    'ara',
    'git',
    'kuş',
    'gmail',
    'example.com',
    'https://example.com/ara',
    'hava durumu',
    'search engine',
    'adresine git',
    'diye ara'
  ])('%j is not a command', (text) => {
    expect(addressCommand(text)).toBeNull()
  })

  it('very long text is never a command', () => {
    expect(addressCommand(`${'a'.repeat(MAX_COMMAND_LENGTH)} ara`)).toBeNull()
  })
})

describe('commandAddressLabel', () => {
  it('shows where Enter will go', () => {
    expect(commandAddressLabel('https://mail.google.com/')).toBe('mail.google.com')
    expect(commandAddressLabel('https://www.youtube.com/')).toBe('youtube.com')
    expect(commandAddressLabel('https://www.bbc.com/news')).toBe('bbc.com/news')
    expect(commandAddressLabel('sahibinden.com')).toBe('sahibinden.com')
  })
})

describe('analyzeAddressBarInput (the main process decision)', () => {
  const TEMPLATE = 'https://duckduckgo.com/?q=%s'

  it('a "go" command becomes the site address', () => {
    expect(analyzeAddressBarInput('gmail adresine git', TEMPLATE, [])).toEqual({
      kind: 'url',
      url: 'https://mail.google.com/'
    })
    expect(analyzeAddressBarInput('sahibinden nokta com adresine git', TEMPLATE, [])).toEqual({
      kind: 'url',
      url: 'https://sahibinden.com/'
    })
  })

  it('a "search" command searches for the words only', () => {
    expect(analyzeAddressBarInput('kuş ara', TEMPLATE, [])).toEqual({
      kind: 'search',
      url: 'https://duckduckgo.com/?q=ku%C5%9F',
      query: 'kuş'
    })
    // Even when the words look like an address.
    expect(analyzeAddressBarInput('example.com ara', TEMPLATE, []).kind).toBe('search')
  })

  it('with commands turned off the text is handled as typed', () => {
    expect(analyzeAddressBarInput('kuş ara', TEMPLATE, null)).toEqual(
      analyzeAddressInput('kuş ara', TEMPLATE)
    )
    expect(analyzeAddressBarInput('gmail adresine git', TEMPLATE, null).kind).toBe('search')
  })

  it('text that is not a command is handled as typed', () => {
    for (const text of [
      'example.com',
      'kedi mama',
      'https://example.com/x',
      'javascript:alert(1)'
    ]) {
      expect(analyzeAddressBarInput(text, TEMPLATE, [])).toEqual(
        analyzeAddressInput(text, TEMPLATE)
      )
    }
  })

  it('a command cannot reach what typing could not: a bad own site falls back to a search', () => {
    const own = [
      { name: 'Dosya', url: 'file:///C:/Windows/win.ini' },
      { name: 'Kod', url: 'javascript:alert(1)' }
    ]
    for (const text of ['dosya adresine git', 'kod aç']) {
      const result = analyzeAddressBarInput(text, TEMPLATE, own)
      expect(result.kind).toBe('search')
      expect(result.url.startsWith('https://duckduckgo.com/?q=')).toBe(true)
    }
  })
})
