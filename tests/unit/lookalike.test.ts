import { domainToASCII } from 'node:url'
import { describe, expect, it } from 'vitest'
import { KNOWN_SITES, editDistance, lookalikeOf, skeleton } from '../../src/main/safety/lookalike'

const trusted = [...KNOWN_SITES, 'garanti.com.tr']
const looks = (host: string): string | null => lookalikeOf(host, trusted)?.looksLike ?? null

describe('skeleton and editDistance', () => {
  it('look-alike letters become one form', () => {
    expect(skeleton('garantı')).toBe(skeleton('garanti'))
    expect(skeleton('gаranti')).toBe(skeleton('garanti')) // Cyrillic а
    expect(skeleton('paypa1')).toBe(skeleton('paypal'))
    expect(skeleton('rnicrosoft')).toBe(skeleton('microsoft'))
    expect(skeleton('işbank')).toBe(skeleton('isbank'))
  })

  it('counts edits, a swap as one', () => {
    expect(editDistance('garanti', 'garnati')).toBe(1)
    expect(editDistance('garanti', 'garatni')).toBe(1)
    expect(editDistance('paypal', 'paypall')).toBe(1)
    expect(editDistance('', 'abc')).toBe(3)
  })
})

describe('lookalikeOf', () => {
  it('trusted sites, their subdomains and related company sites are fine', () => {
    for (const host of [
      'www.garanti.com.tr',
      'accounts.google.com',
      'www.turkiye.gov.tr',
      'login.microsoftonline.com',
      'lh3.googleusercontent.com',
      'www.google.com.tr',
      'www.wikipedia.org',
      'www.hurriyet.com.tr',
      'localhost',
      '127.0.0.1'
    ]) {
      expect(looks(host), host).toBeNull()
    }
  })

  it('same name with other letters or another ending', () => {
    expect(looks(domainToASCII('garantı.com.tr'))).toBe('garanti.com.tr')
    expect(looks(domainToASCII('gаranti.com.tr'))).toBe('garanti.com.tr')
    expect(looks(domainToASCII('garantı.com'))).toBe('garanti.com.tr') // garantı.com
    expect(looks('paypa1.com')).toBe('paypal.com')
    expect(looks('turkiye.gov.com')).toBe('turkiye.gov.tr')
    expect(lookalikeOf(domainToASCII('garantı.com'), trusted)?.site).toBe('garantı.com')
  })

  it('a letter or two off', () => {
    expect(looks('paypall.com')).toBe('paypal.com')
    expect(looks('ziraatbnak.com.tr')).toBe('ziraatbank.com.tr')
    expect(looks('sahibindenn.com')).toBe('sahibinden.com')
  })

  it('a trusted name inside another address', () => {
    expect(looks('garanti-giris.com')).toBe('garanti.com.tr')
    expect(looks('garantibbva-giris.net')).toBe('garantibbva.com.tr')
    expect(looks('garanti.com.tr.guvenli-giris.xyz')).toBe('garanti.com.tr')
    expect(looks('secure-paypal-login.net')).toBe('paypal.com')
    expect(looks('hepsiburada-kampanya.shop')).toBe('hepsiburada.com')
  })

  it('ordinary words are not matched inside other names; sites the user trusts are skipped', () => {
    expect(looks('turkiyefinans.com.tr')).toBeNull()
    expect(lookalikeOf('garanti-giris.com', trusted, ['garanti-giris.com'])).toBeNull()
  })
})
