import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Database } from '../../src/main/storage/database'
import {
  DEFAULT_WINDOW_HEIGHT,
  DEFAULT_WINDOW_WIDTH,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  readWindowState,
  windowPlacement,
  WindowStateStore,
  type Rect
} from '../../src/main/app/window-state'

const primary: Rect = { x: 0, y: 0, width: 1920, height: 1040 }
const second: Rect = { x: 1920, y: 0, width: 1280, height: 984 }

describe('windowPlacement', () => {
  it('opens at the default size when nothing was saved', () => {
    expect(windowPlacement(null, [primary], primary)).toEqual({
      bounds: { width: DEFAULT_WINDOW_WIDTH, height: DEFAULT_WINDOW_HEIGHT },
      maximized: false
    })
  })

  it('keeps the saved size, position and maximized state', () => {
    const bounds = { x: 100, y: 50, width: 1500, height: 900 }
    expect(windowPlacement({ bounds, maximized: true }, [primary], primary)).toEqual({
      bounds,
      maximized: true
    })
  })

  it('keeps a window on a second screen while that screen is there', () => {
    const bounds = { x: 2000, y: 100, width: 1000, height: 700 }
    expect(
      windowPlacement({ bounds, maximized: false }, [primary, second], primary).bounds
    ).toEqual(bounds)
  })

  it('centres on the primary screen when the saved screen is gone', () => {
    const bounds = { x: 2000, y: 100, width: 1000, height: 700 }
    expect(windowPlacement({ bounds, maximized: true }, [primary], primary)).toEqual({
      bounds: { x: 460, y: 170, width: 1000, height: 700 },
      maximized: true
    })
  })

  it('treats a window whose title bar is off screen as lost', () => {
    // Only the bottom of the window shows: the title bar is above the screen.
    const above = { x: 100, y: -600, width: 1000, height: 700 }
    expect(windowPlacement({ bounds: above, maximized: false }, [primary], primary).bounds).toEqual(
      { x: 460, y: 170, width: 1000, height: 700 }
    )
    // Barely a corner on the screen.
    const corner = { x: 1900, y: 100, width: 1000, height: 700 }
    expect(windowPlacement({ bounds: corner, maximized: false }, [primary], primary).bounds.x).toBe(
      460
    )
  })

  it('never goes below the minimum or above the work area', () => {
    const tiny = windowPlacement(
      { bounds: { x: 10, y: 10, width: 100, height: 50 }, maximized: false },
      [primary],
      primary
    ).bounds
    expect(tiny.width).toBe(MIN_WINDOW_WIDTH)
    expect(tiny.height).toBe(MIN_WINDOW_HEIGHT)
    const huge = windowPlacement(
      { bounds: { x: 0, y: 0, width: 5000, height: 3000 }, maximized: false },
      [primary],
      primary
    ).bounds
    expect(huge.width).toBe(primary.width)
    expect(huge.height).toBe(primary.height)
  })
})

describe('readWindowState', () => {
  it('accepts a valid state and rejects damaged ones', () => {
    const state = { bounds: { x: -8, y: -8, width: 1936, height: 1056 }, maximized: true }
    expect(readWindowState(state)).toEqual(state)
    expect(readWindowState(null)).toBeNull()
    expect(
      readWindowState({ bounds: { x: 0, y: 0, width: 0, height: 10 }, maximized: false })
    ).toBeNull()
    expect(
      readWindowState({ bounds: { x: 0.5, y: 0, width: 10, height: 10 }, maximized: false })
    ).toBeNull()
    expect(
      readWindowState({ bounds: { x: 0, y: 0, width: 10, height: 10 }, maximized: 'yes' })
    ).toBeNull()
  })
})

describe('WindowStateStore', () => {
  let db: Database
  beforeEach(() => {
    db = openDatabase(':memory:')
  })
  afterEach(() => {
    db.close()
  })

  it('is empty at first, keeps the last saved state', () => {
    const store = new WindowStateStore(db)
    expect(store.load()).toBeNull()
    store.save({ bounds: { x: 1, y: 2, width: 800, height: 600 }, maximized: false })
    store.save({ bounds: { x: 10.4, y: 20.6, width: 1000, height: 700 }, maximized: true })
    expect(store.load()).toEqual({
      bounds: { x: 10, y: 21, width: 1000, height: 700 },
      maximized: true
    })
  })

  it('ignores a damaged row and does not save an invalid state', () => {
    const store = new WindowStateStore(db)
    db.prepare("INSERT INTO window_state (id, data) VALUES (1, '{not json')").run()
    expect(store.load()).toBeNull()
    store.save({ bounds: { x: 0, y: 0, width: Number.NaN, height: 10 }, maximized: false })
    expect(store.load()).toBeNull()
  })
})
