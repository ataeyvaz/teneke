import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../../src/shared/settings'
import { openDatabase } from '../../src/main/storage/database'
import {
  MAX_SAVED_ENTRIES,
  MAX_SAVED_TABS,
  readSavedSession,
  savableHistory,
  type SavedWindow
} from '../../src/main/session/session-state'
import { SessionRecorder, SessionStore } from '../../src/main/session/SessionRecorder'

const page = (n: number): { url: string; title: string } => ({
  url: `https://e${String(n)}.example/`,
  title: `Sayfa ${String(n)}`
})
const win = (
  tabs: SavedWindow['tabs'],
  activeIndex = 0,
  split: SavedWindow['split'] = null
): SavedWindow => ({
  tabs,
  activeIndex,
  split
})

describe('savableHistory', () => {
  it('keeps websites only and points at the same page', () => {
    const entries = [
      { url: 'about:blank', title: '' },
      page(1),
      page(2),
      { url: 'app://ui/x', title: '' }
    ]
    expect(savableHistory(entries, 2)).toEqual({ entries: [page(1), page(2)], index: 1 })
    // The current entry was dropped: the nearest kept one before it.
    expect(savableHistory(entries, 3)).toEqual({ entries: [page(1), page(2)], index: 1 })
    expect(savableHistory([{ url: 'about:blank', title: '' }], 0)).toBeNull()
  })

  it('keeps at most MAX_SAVED_ENTRIES around the current page', () => {
    const entries = Array.from({ length: 120 }, (_v, i) => page(i))
    const kept = savableHistory(entries, 100)
    expect(kept?.entries).toHaveLength(MAX_SAVED_ENTRIES)
    expect(kept?.entries[kept.index]).toEqual(page(100))
  })
})

describe('readSavedSession', () => {
  it('reads a saved session back', () => {
    const session = {
      version: 1,
      windows: [win([{ startPage: false, entries: [page(1)], index: 0 }, { startPage: true }], 1)]
    }
    expect(readSavedSession(session)).toEqual(session)
  })

  it('never trusts the file: bad addresses are dropped and positions follow', () => {
    const session = readSavedSession({
      version: 1,
      windows: [
        win(
          [
            { startPage: false, entries: [{ url: 'file:///C:/x', title: '' }], index: 0 },
            { startPage: false, entries: [page(1)], index: 0 },
            { startPage: false, entries: [{ url: 'javascript:alert(1)', title: '' }], index: 0 },
            { startPage: false, entries: [page(2)], index: 0 }
          ],
          3,
          [1, 3]
        )
      ]
    })
    expect(session?.windows[0]).toEqual(
      win(
        [
          { startPage: false, entries: [page(1)], index: 0 },
          { startPage: false, entries: [page(2)], index: 0 }
        ],
        1,
        [0, 1]
      )
    )
  })

  it('drops a split whose tab is gone, and windows without tabs', () => {
    const session = readSavedSession({
      version: 1,
      windows: [
        win(
          [
            { startPage: false, entries: [page(1)], index: 0 },
            { startPage: false, entries: [], index: 0 }
          ],
          0,
          [0, 1]
        ),
        win([{ startPage: false, entries: [{ url: 'chrome://x', title: '' }], index: 0 }])
      ]
    })
    expect(session?.windows).toEqual([win([{ startPage: false, entries: [page(1)], index: 0 }])])
  })

  it('cuts a huge session down to the limits', () => {
    const tabs = Array.from({ length: MAX_SAVED_TABS + 50 }, (_v, i) => ({
      startPage: false as const,
      entries: [page(i)],
      index: 0
    }))
    expect(readSavedSession({ version: 1, windows: [win(tabs)] })?.windows[0]?.tabs).toHaveLength(
      MAX_SAVED_TABS
    )
  })

  it('anything else is no session', () => {
    for (const raw of [null, {}, { version: 2, windows: [] }, { version: 1, windows: [] }, 'x']) {
      expect(readSavedSession(raw)).toBeNull()
    }
  })
})

describe('SessionStore', () => {
  it('saves, loads and clears the session', () => {
    const store = new SessionStore(openDatabase(':memory:'))
    expect(store.load()).toBeNull()
    const session = {
      version: 1 as const,
      windows: [win([{ startPage: false, entries: [page(1)], index: 0 }])]
    }
    store.save(session)
    expect(store.load()).toEqual(session)
    store.clear()
    expect(store.load()).toBeNull()
  })
})

describe('SessionRecorder', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  function setup(enabled = true): {
    recorder: SessionRecorder
    store: { save: ReturnType<typeof vi.fn>; clear: ReturnType<typeof vi.fn> }
    on: { value: boolean }
  } {
    const store = { save: vi.fn(), clear: vi.fn() }
    const on = { value: enabled }
    return { recorder: new SessionRecorder(store, () => on.value, 1000), store, on }
  }
  const source = (saved: SavedWindow): { snapshot: () => SavedWindow } => ({
    snapshot: () => saved
  })
  const one = win([{ startPage: false, entries: [page(1)], index: 0 }])
  const two = win([{ startPage: false, entries: [page(2)], index: 0 }])

  it('writes once after a burst of changes', () => {
    const { recorder, store } = setup()
    recorder.add(1, source(one))
    recorder.changed()
    recorder.changed()
    expect(store.save).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1000)
    expect(store.save).toHaveBeenCalledTimes(1)
    expect(store.save).toHaveBeenCalledWith({ version: 1, windows: [one] })
  })

  it('closing one window of two forgets it; the last one stays saved', () => {
    const { recorder, store } = setup()
    recorder.add(1, source(one))
    recorder.add(2, source(two))
    recorder.closed(2)
    expect(store.save).toHaveBeenLastCalledWith({ version: 1, windows: [one] })
    recorder.closed(1)
    expect(store.save).toHaveBeenLastCalledWith({ version: 1, windows: [one] })
  })

  it('keeps nothing when the setting is off, or when no tab is left', () => {
    const { recorder, store, on } = setup(false)
    recorder.add(1, source(one))
    recorder.save()
    expect(store.clear).toHaveBeenCalled()
    expect(store.save).not.toHaveBeenCalled()
    on.value = true
    recorder.add(2, source(win([])))
    recorder.closed(1)
    recorder.save()
    expect(store.save).not.toHaveBeenCalled()
  })

  it('writes nothing more once stopped (the database is closing)', () => {
    const { recorder, store } = setup()
    recorder.add(1, source(one))
    recorder.stop()
    const writes = store.save.mock.calls.length
    recorder.changed()
    vi.advanceTimersByTime(5000)
    recorder.save()
    expect(store.save.mock.calls.length).toBe(writes)
  })

  it('a window that fails to answer does not stop the others from being saved', () => {
    const { recorder, store } = setup()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    recorder.add(1, {
      snapshot: () => {
        throw new Error('gone')
      }
    })
    recorder.add(2, source(two))
    recorder.save()
    expect(store.save).toHaveBeenLastCalledWith({ version: 1, windows: [two] })
    warn.mockRestore()
  })

  it('is on by default', () => {
    expect(DEFAULT_SETTINGS.restoreSession).toBe(true)
  })
})

describe('hidden tabs in the saved session', () => {
  it('keeps the hidden mark', () => {
    const session = {
      version: 1,
      windows: [
        win([
          { startPage: false, entries: [page(1)], index: 0 },
          { startPage: false, entries: [page(2)], index: 0, hidden: true },
          { startPage: true, hidden: true }
        ])
      ]
    }
    expect(readSavedSession(session)).toEqual(session)
  })

  it('refuses anything but "true" as the mark', () => {
    const bad = { version: 1, windows: [win([{ startPage: true, hidden: 'yes' }] as never)] }
    expect(readSavedSession(bad)).toBeNull()
  })
})
