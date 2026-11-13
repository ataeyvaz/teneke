import { describe, expect, it } from 'vitest'
import {
  SIDEBAR_COLLAPSED_WIDTH,
  SIDEBAR_WIDTH,
  TAB_STRIP_HEIGHT,
  TOOLBAR_HEIGHT
} from '../../src/shared/constants'
import { DEFAULT_SETTINGS, type LayoutSettings } from '../../src/shared/settings'
import { contentArea } from '../../src/main/app/window-layout'
import { parseSetting } from '../../src/main/settings/settings-schema'

const WINDOW = { width: 1280, height: 800 }
const layout = (changes: Partial<LayoutSettings>): LayoutSettings => ({
  ...DEFAULT_SETTINGS.layout,
  ...changes
})

describe('contentArea', () => {
  it('default: tab strip and toolbar above the page', () => {
    expect(contentArea(WINDOW, layout({}))).toEqual({
      x: 0,
      y: TAB_STRIP_HEIGHT + TOOLBAR_HEIGHT,
      width: 1280,
      height: 800 - TAB_STRIP_HEIGHT - TOOLBAR_HEIGHT
    })
  })

  it('address bar at the bottom: tabs stay on top, the page starts under them', () => {
    expect(contentArea(WINDOW, layout({ addressBar: 'bottom' }))).toEqual({
      x: 0,
      y: TAB_STRIP_HEIGHT,
      width: 1280,
      height: 800 - TAB_STRIP_HEIGHT - TOOLBAR_HEIGHT
    })
  })

  it('tabs on the left: no tab strip, the list takes width', () => {
    expect(contentArea(WINDOW, layout({ tabs: 'left' }))).toEqual({
      x: SIDEBAR_WIDTH,
      y: TOOLBAR_HEIGHT,
      width: 1280 - SIDEBAR_WIDTH,
      height: 800 - TOOLBAR_HEIGHT
    })
    expect(
      contentArea(WINDOW, layout({ tabs: 'left', sidebarCollapsed: true, addressBar: 'bottom' }))
    ).toEqual({
      x: SIDEBAR_COLLAPSED_WIDTH,
      y: 0,
      width: 1280 - SIDEBAR_COLLAPSED_WIDTH,
      height: 800 - TOOLBAR_HEIGHT
    })
  })

  it('narrowing only matters for left tabs', () => {
    expect(contentArea(WINDOW, layout({ sidebarCollapsed: true }))).toEqual(
      contentArea(WINDOW, layout({}))
    )
  })

  it('never negative in a tiny window', () => {
    const area = contentArea({ width: 100, height: 50 }, layout({ tabs: 'left' }))
    expect(area.width).toBe(0)
    expect(area.height).toBe(2)
    const none = contentArea({ width: 0, height: 0 }, layout({}))
    expect(none).toEqual({ x: 0, y: 0, width: 0, height: 0 })
  })
})

describe('layout setting check', () => {
  it('accepts the four layouts and refuses anything else', () => {
    for (const addressBar of ['top', 'bottom'] as const) {
      for (const tabs of ['top', 'left'] as const) {
        expect(parseSetting('layout', layout({ addressBar, tabs })).ok).toBe(true)
      }
    }
    expect(parseSetting('layout', { ...DEFAULT_SETTINGS.layout, tabs: 'right' }).ok).toBe(false)
    expect(parseSetting('layout', { ...DEFAULT_SETTINGS.layout, sidebarCollapsed: 1 }).ok).toBe(
      false
    )
    expect(parseSetting('layout', { addressBar: 'top' }).ok).toBe(false)
  })
})
