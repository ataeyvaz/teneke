import { describe, expect, it } from 'vitest'
import { buildWindowTitle, formatClock, msUntilNextMinute } from '../../src/main/app/title-bar'
import {
  parseWeatherResponse,
  weatherRequestUrl,
  weatherSymbol
} from '../../src/main/weather/weather'

const MOTTO = 'Bana ne abi, en büyük Beşiktaş'
const at = (hours: number, minutes: number, seconds = 0): Date =>
  new Date(2026, 10, 12, hours, minutes, seconds)

describe('buildWindowTitle', () => {
  it('shows motto, clock, weather and the page title', () => {
    expect(
      buildWindowTitle({
        motto: MOTTO,
        now: at(14, 32),
        place: 'İstanbul',
        weather: { temperature: 12, code: 0 },
        pageTitle: ' YouTube '
      })
    ).toBe('Bana ne abi, en büyük Beşiktaş · 14:32 · İstanbul 12°C ☀ — YouTube')
  })

  it('leaves the weather out while it is unknown, and the dash without a page title', () => {
    expect(
      buildWindowTitle({
        motto: MOTTO,
        now: at(9, 5),
        place: 'İstanbul',
        weather: null,
        pageTitle: ''
      })
    ).toBe('Bana ne abi, en büyük Beşiktaş · 09:05')
  })

  it('shows sub-zero temperatures without a symbol for unknown codes', () => {
    expect(
      buildWindowTitle({
        motto: MOTTO,
        now: at(0, 0),
        place: 'İstanbul',
        weather: { temperature: -3, code: 42 },
        pageTitle: ''
      })
    ).toBe('Bana ne abi, en büyük Beşiktaş · 00:00 · İstanbul -3°C')
  })
})

describe('clock helpers', () => {
  it('pads hours and minutes', () => {
    expect(formatClock(at(7, 4))).toBe('07:04')
    expect(formatClock(at(23, 59))).toBe('23:59')
  })

  it('waits until the next full minute', () => {
    expect(msUntilNextMinute(at(10, 0, 0))).toBe(60_000)
    expect(msUntilNextMinute(at(10, 0, 45))).toBe(15_000)
  })
})

describe('weather', () => {
  it('asks Open-Meteo only for the fixed coordinates and two values', () => {
    const url = new URL(weatherRequestUrl(41.01, 28.98))
    expect(url.origin).toBe('https://api.open-meteo.com')
    expect(url.searchParams.get('latitude')).toBe('41.01')
    expect(url.searchParams.get('longitude')).toBe('28.98')
    expect(url.searchParams.get('current')).toBe('temperature_2m,weather_code')
  })

  it('reads a valid answer and rounds the temperature', () => {
    expect(
      parseWeatherResponse({ current: { temperature_2m: 12.6, weather_code: 3, extra: 'x' } })
    ).toEqual({ temperature: 13, code: 3 })
    expect(parseWeatherResponse({ current: { temperature_2m: -0.4, weather_code: 0 } })).toEqual({
      temperature: 0,
      code: 0
    })
  })

  it.each([
    ['nothing', null],
    ['a string', 'sunny'],
    ['no current block', { hourly: {} }],
    ['a text temperature', { current: { temperature_2m: '12', weather_code: 0 } }],
    ['an absurd temperature', { current: { temperature_2m: 1e9, weather_code: 0 } }],
    ['an unknown code range', { current: { temperature_2m: 10, weather_code: 500 } }],
    ['a fractional code', { current: { temperature_2m: 10, weather_code: 1.5 } }]
  ])('rejects %s', (_label, raw) => {
    expect(parseWeatherResponse(raw)).toBeNull()
  })

  it('maps weather codes to symbols', () => {
    expect(weatherSymbol(0)).toBe('☀')
    expect(weatherSymbol(3)).toBe('☁')
    expect(weatherSymbol(63)).toBe('🌧')
    expect(weatherSymbol(73)).toBe('❄')
    expect(weatherSymbol(95)).toBe('⛈')
    expect(weatherSymbol(42)).toBe('')
  })
})
