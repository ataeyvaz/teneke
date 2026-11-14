import { describe, expect, it } from 'vitest'
import { parseSetting } from '../../src/main/settings/settings-schema'
import {
  isTypingInput,
  shouldSleep,
  sleepThresholdMs,
  type SleepCandidate
} from '../../src/main/tabs/tab-sleep'

const MINUTE = 60_000
const idle: SleepCandidate = {
  shown: false,
  hiddenSince: 0,
  audible: false,
  fullscreen: false,
  hasError: false,
  loading: false,
  typedInto: false,
  usingMedia: false,
  url: 'https://example.com/'
}

describe('shouldSleep', () => {
  it('a website tab hidden for long enough goes to sleep', () => {
    expect(shouldSleep(idle, 30 * MINUTE, 30 * MINUTE)).toBe(true)
    expect(shouldSleep(idle, 29 * MINUTE, 30 * MINUTE)).toBe(false)
  })

  it.each([
    ['on screen', { shown: true }],
    ['playing sound', { audible: true }],
    ['in fullscreen', { fullscreen: true }],
    ['showing the error page', { hasError: true }],
    ['still loading', { loading: true }],
    ['typed into (unsent form)', { typedInto: true }],
    ['let use the camera or microphone (a call)', { usingMedia: true }],
    ['not a website', { url: 'about:blank' }]
  ])('never when %s', (_label, change) => {
    expect(shouldSleep({ ...idle, ...change }, 99 * MINUTE, MINUTE)).toBe(false)
  })

  it('never when the setting is "never" (0)', () => {
    expect(shouldSleep(idle, 99 * MINUTE, 0)).toBe(false)
  })
})

describe('isTypingInput', () => {
  const key = (
    k: string,
    mods: Partial<{ control: boolean; meta: boolean; alt: boolean }> = {}
  ) => ({
    type: 'keyDown',
    key: k,
    control: false,
    meta: false,
    alt: false,
    ...mods
  })
  it('letters, digits, space, Backspace and Delete are typing', () => {
    for (const k of ['a', 'Ş', '5', ' ', 'Backspace', 'Delete'])
      expect(isTypingInput(key(k))).toBe(true)
  })
  it('shortcuts and navigation keys are not', () => {
    expect(isTypingInput(key('t', { control: true }))).toBe(false)
    expect(isTypingInput(key('Tab'))).toBe(false)
    expect(isTypingInput(key('ArrowDown'))).toBe(false)
    expect(isTypingInput({ ...key('a'), type: 'keyUp' })).toBe(false)
  })
})

describe('sleep threshold', () => {
  it('minutes from the setting; e2e override only when not packaged', () => {
    expect(sleepThresholdMs(30, false, {})).toBe(30 * MINUTE)
    expect(sleepThresholdMs(30, false, { TENEKE_E2E_TAB_SLEEP_MS: '1500' })).toBe(1500)
    expect(sleepThresholdMs(30, true, { TENEKE_E2E_TAB_SLEEP_MS: '1500' })).toBe(30 * MINUTE)
    expect(sleepThresholdMs(30, false, { TENEKE_E2E_TAB_SLEEP_MS: 'x' })).toBe(30 * MINUTE)
    // "Never" wins over the test override.
    expect(sleepThresholdMs(0, false, { TENEKE_E2E_TAB_SLEEP_MS: '1500' })).toBe(0)
  })

  it('the setting takes the offered choices only', () => {
    for (const m of [0, 15, 30, 60, 120]) expect(parseSetting('tabSleepMinutes', m).ok).toBe(true)
    for (const m of [1, -5, 30.5, '30', null])
      expect(parseSetting('tabSleepMinutes', m).ok).toBe(false)
  })
})
