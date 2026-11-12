import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { safeFileName, uniquePath } from '../../src/main/downloads/download-location'
import { placeQueryArgs, setSettingArgs } from '../../src/main/ipc/schemas'
import { withoutGoogleAi } from '../../src/main/sessions/google-ai'
import { geocodingUrl, parsePlaces } from '../../src/main/weather/geocoding'

describe('withoutGoogleAi', () => {
  it.each([
    ['https://www.google.com/search?q=kahve', 'https://www.google.com/search?q=kahve&udm=14'],
    ['https://google.com.tr/search?q=a&hl=tr', 'https://google.com.tr/search?q=a&hl=tr&udm=14'],
    ['https://www.google.co.uk/search?q=x', 'https://www.google.co.uk/search?q=x&udm=14']
  ])('opens %s in the "Web" view', (input, expected) => {
    expect(withoutGoogleAi(input)).toBe(expected)
  })

  it.each([
    ['already a chosen view', 'https://www.google.com/search?q=a&udm=2'],
    ['old image tab', 'https://www.google.com/search?q=a&tbm=isch'],
    ['no query', 'https://www.google.com/search'],
    ['another path', 'https://www.google.com/maps?q=a'],
    ['another site', 'https://www.bing.com/search?q=a'],
    ['a look-alike host', 'https://google.com.evil.example/search?q=a'],
    ['a subdomain trick', 'https://www.google.com.example.org/search?q=a'],
    ['not a URL', 'nope']
  ])('leaves %s alone', (_label, input) => {
    expect(withoutGoogleAi(input)).toBeNull()
  })
})

describe('place search', () => {
  it('asks only for the typed name, in Turkish', () => {
    const url = new URL(geocodingUrl('  Kadıköy '))
    expect(url.origin).toBe('https://geocoding-api.open-meteo.com')
    expect(url.searchParams.get('name')).toBe('Kadıköy')
    expect(url.searchParams.get('language')).toBe('tr')
  })

  it('turns results into readable places', () => {
    expect(
      parsePlaces({
        results: [
          {
            name: 'Kadıköy',
            latitude: 40.98765,
            longitude: 29.02811,
            admin1: 'İstanbul',
            country: 'Türkiye'
          },
          {
            name: 'İstanbul',
            latitude: 41.01,
            longitude: 28.95,
            admin1: 'İstanbul',
            country: 'Türkiye'
          },
          { name: '', latitude: 0, longitude: 0 }
        ]
      })
    ).toEqual([
      { name: 'Kadıköy, İstanbul, Türkiye', latitude: 40.99, longitude: 29.03 },
      { name: 'İstanbul, Türkiye', latitude: 41.01, longitude: 28.95 }
    ])
  })

  it.each([
    ['nothing', null],
    ['no results', {}],
    ['a broken latitude', { results: [{ name: 'x', latitude: 200, longitude: 0 }] }],
    ['text coordinates', { results: [{ name: 'x', latitude: '1', longitude: '2' }] }]
  ])('returns no places for %s', (_label, raw) => {
    expect(parsePlaces(raw)).toEqual([])
  })
})

describe('download file names', () => {
  it.each([
    ['rapor.pdf', 'rapor.pdf'],
    ['..\\..\\Windows\\evil.exe', 'evil.exe'],
    ['../../etc/passwd', 'passwd'],
    ['a<b>c:d"e|f?g*h.txt', 'a_b_c_d_e_f_g_h.txt'],
    ['CON', '_CON'],
    ['nul.txt', '_nul.txt'],
    ['  .gizli. ', 'gizli'],
    ['', 'indirme'],
    // Right-to-left override: would look like "faturaexe.pdf" on screen.
    ['fatura‮fdp.exe', 'faturafdp.exe'],
    ['set​up.e​xe', 'setup.exe'],
    ['rapor.pdf' + ' '.repeat(80) + '.exe', 'rapor.pdf .exe'],
    ['a 　b.txt', 'a b.txt']
  ])('cleans %j to %j', (raw, expected) => {
    expect(safeFileName(raw)).toBe(expected)
  })

  it('never overwrites an existing file', () => {
    const taken = new Set([join('D', 'a.pdf'), join('D', 'a (1).pdf')])
    expect(uniquePath('D', 'a.pdf', (path) => taken.has(path))).toBe(join('D', 'a (2).pdf'))
    expect(uniquePath('D', 'b.pdf', (path) => taken.has(path))).toBe(join('D', 'b.pdf'))
  })
})

describe('settings IPC rules', () => {
  it('accepts known keys only (values are checked by the store)', () => {
    expect(setSettingArgs.safeParse(['searchEngine', 'bing']).success).toBe(true)
    expect(setSettingArgs.safeParse(['__proto__', {}]).success).toBe(false)
    expect(setSettingArgs.safeParse(['unknown', 1]).success).toBe(false)
    expect(setSettingArgs.safeParse(['dualSearch']).success).toBe(false) // value missing
    expect(setSettingArgs.safeParse(['dualSearch', true, 'extra']).success).toBe(false)
  })

  it('limits place queries', () => {
    expect(placeQueryArgs.safeParse(['Kadıköy']).success).toBe(true)
    expect(placeQueryArgs.safeParse(['x'.repeat(101)]).success).toBe(false)
    expect(placeQueryArgs.safeParse(['a\nb']).success).toBe(false)
    expect(placeQueryArgs.safeParse([42]).success).toBe(false)
  })
})
