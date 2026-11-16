import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../../src/shared/settings'
import { parseSetting } from '../../src/main/settings/settings-schema'
import { resolvedTheme, windowBackground } from '../../src/main/app/window-theme'

describe('theme', () => {
  it('dark by default; three choices only', () => {
    expect(DEFAULT_SETTINGS.theme).toBe('dark')
    expect(parseSetting('theme', 'light')).toEqual({ ok: true, value: 'light' })
    expect(parseSetting('theme', 'system')).toEqual({ ok: true, value: 'system' })
    expect(parseSetting('theme', 'pink')).toEqual({ ok: false })
  })

  it('"system" follows Windows', () => {
    expect(resolvedTheme('dark', false)).toBe('dark')
    expect(resolvedTheme('light', true)).toBe('light')
    expect(resolvedTheme('system', true)).toBe('dark')
    expect(resolvedTheme('system', false)).toBe('light')
  })

  it('the window background matches, violet for a private window', () => {
    expect(windowBackground('dark', false, false)).toBe('#171717')
    expect(windowBackground('light', false, true)).toBe('#fafafa')
    expect(windowBackground('system', true, true)).toBe('#1a1325')
    expect(windowBackground('system', true, false)).toBe('#f5f3ff')
  })
})
