import { describe, expect, it } from 'vitest'
import { aboutInfo } from '../../src/main/app/about'
import { SETTINGS_SECTIONS } from '../../src/renderer/src/lib/settings-sections'

describe('aboutInfo', () => {
  it('takes Teneke, Chromium and Electron versions', () => {
    expect(aboutInfo('0.2.0', { chrome: '140.0.1', electron: '45.3.1' }, true)).toEqual({
      version: '0.2.0',
      chromium: '140.0.1',
      electron: '45.3.1',
      packaged: true
    })
  })

  it('a missing version is empty, never "undefined"', () => {
    expect(aboutInfo('0.2.0', {}, false)).toMatchObject({ chromium: '', electron: '' })
  })

  it('"Hakkında" is the last settings section', () => {
    expect(SETTINGS_SECTIONS.at(-1)).toEqual({ id: 'about', title: 'Hakkında' })
  })
})
