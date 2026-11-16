import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ desktopCapturer: { getSources: vi.fn() } }))

import { HelloDialogWatcher } from '../../src/main/app/HelloDialogWatcher'
import {
  HELLO_POLL_MS,
  HELLO_WATCH_MS,
  helloDialogBehind,
  startsHelloWatch,
  windowHandleOf,
  type ListedWindow
} from '../../src/main/app/hello-dialog'

const OWN = 'window:100:1'
const own: ListedWindow = { id: 'window:100:0', name: 'Teneke' }
const dialog: ListedWindow = { id: 'window:200:0', name: 'Windows Güvenliği' }
const other: ListedWindow = { id: 'window:300:0', name: 'Notepad' }

describe('hello dialog rules', () => {
  it('reads the window handle from a source id', () => {
    expect(windowHandleOf('window:5706462:1')).toBe('5706462')
    for (const id of ['screen:0:0', 'window:abc:0', 'window:1', '', 'window:1:0:extra']) {
      expect(windowHandleOf(id)).toBeNull()
    }
  })

  it('finds the dialog only directly behind our window', () => {
    expect(helloDialogBehind([own, dialog, other], OWN)).toBe('200')
    // An always-on-top window above us does not matter.
    expect(helloDialogBehind([other, own, dialog], OWN)).toBe('200')
    expect(helloDialogBehind([own, { ...dialog, name: 'Windows Security' }], OWN)).toBe('200')
    expect(helloDialogBehind([own, { ...dialog, name: 'Windows-Sicherheit' }], OWN)).toBe('200')
    // Another window in between would get the focus instead: leave it alone.
    expect(helloDialogBehind([own, other, dialog], OWN)).toBeNull()
    // In front of us already: nothing to do.
    expect(helloDialogBehind([dialog, own, other], OWN)).toBeNull()
    expect(helloDialogBehind([own, other], OWN)).toBeNull()
    expect(helloDialogBehind([own], OWN)).toBeNull()
    expect(helloDialogBehind([], OWN)).toBeNull()
  })

  it('never yields to a look-alike title, or without knowing our own window', () => {
    for (const name of ['windows güvenliği', 'Windows Güvenliği - Notepad', 'Security', '']) {
      expect(helloDialogBehind([own, { id: 'window:200:0', name }], OWN)).toBeNull()
    }
    expect(helloDialogBehind([own, dialog], 'window:999:0')).toBeNull()
    expect(helloDialogBehind([own, dialog], 'not-an-id')).toBeNull()
    expect(
      helloDialogBehind([own, { id: 'screen:0:0', name: 'Windows Güvenliği' }], OWN)
    ).toBeNull()
  })

  it('watches after clicks and Enter / Space, not after typing or scrolling', () => {
    expect(startsHelloWatch('mouseDown', undefined)).toBe(true)
    expect(startsHelloWatch('gestureTap', undefined)).toBe(true)
    expect(startsHelloWatch('rawKeyDown', 'Enter')).toBe(true)
    expect(startsHelloWatch('rawKeyDown', ' ')).toBe(true)
    const ignored: [string, string | undefined][] = [
      ['rawKeyDown', 'a'],
      ['rawKeyDown', undefined],
      ['keyUp', 'Enter'],
      ['char', 'Enter'],
      ['mouseMove', undefined],
      ['mouseWheel', undefined],
      ['mouseUp', undefined]
    ]
    for (const [type, code] of ignored) expect(startsHelloWatch(type, code)).toBe(false)
  })
})

describe('HelloDialogWatcher', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  function setup(windows: () => ListedWindow[]) {
    const state = { focused: true, destroyed: false }
    const blur = vi.fn(() => {
      state.focused = false
    })
    const window = {
      isFocused: () => state.focused,
      isDestroyed: () => state.destroyed,
      getMediaSourceId: () => OWN,
      blur
    }
    const list = vi.fn(() => Promise.resolve().then(windows))
    const watcher = new HelloDialogWatcher(window as never, list)
    return { watcher, list, blur, state }
  }

  it('does nothing until the user acts in a page', async () => {
    const { list } = setup(() => [own, dialog])
    await vi.advanceTimersByTimeAsync(HELLO_WATCH_MS * 2)
    expect(list).not.toHaveBeenCalled()
  })

  it('brings the dialog forward once it appears, then stops looking', async () => {
    let shown = false
    const { watcher, list, blur } = setup(() => (shown ? [own, dialog, other] : [own, other]))
    watcher.noteActivation()
    await vi.advanceTimersByTimeAsync(HELLO_POLL_MS * 3)
    expect(blur).not.toHaveBeenCalled()
    shown = true
    await vi.advanceTimersByTimeAsync(HELLO_POLL_MS)
    expect(blur).toHaveBeenCalledTimes(1)
    const looks = list.mock.calls.length
    await vi.advanceTimersByTimeAsync(HELLO_WATCH_MS)
    expect(list.mock.calls.length).toBe(looks)
  })

  it('gives up after the watch time', async () => {
    const { watcher, list, blur } = setup(() => [own, other])
    watcher.noteActivation()
    await vi.advanceTimersByTimeAsync(HELLO_WATCH_MS * 3)
    expect(blur).not.toHaveBeenCalled()
    expect(list.mock.calls.length).toBeLessThanOrEqual(HELLO_WATCH_MS / HELLO_POLL_MS)
    expect(list.mock.calls.length).toBeGreaterThan(3)
  })

  it('does not read the window list while the browser is not in front', async () => {
    const { watcher, list, blur, state } = setup(() => [own, dialog])
    state.focused = false
    watcher.noteActivation()
    await vi.advanceTimersByTimeAsync(HELLO_WATCH_MS)
    expect(list).not.toHaveBeenCalled()
    expect(blur).not.toHaveBeenCalled()
  })

  it('yields to the same dialog only once (the user may click back on purpose)', async () => {
    const { watcher, blur, state } = setup(() => [own, dialog])
    watcher.noteActivation()
    await vi.advanceTimersByTimeAsync(HELLO_POLL_MS)
    expect(blur).toHaveBeenCalledTimes(1)
    state.focused = true // the user clicked back into the browser
    watcher.noteActivation()
    await vi.advanceTimersByTimeAsync(HELLO_WATCH_MS)
    expect(blur).toHaveBeenCalledTimes(1)
  })

  it('stops quietly when the window list cannot be read or the window is gone', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const failing = setup(() => {
      throw new Error('no window list')
    })
    failing.watcher.noteActivation()
    await vi.advanceTimersByTimeAsync(HELLO_WATCH_MS)
    expect(failing.list).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledTimes(1)

    const closed = setup(() => [own, dialog])
    closed.watcher.noteActivation()
    closed.watcher.dispose()
    await vi.advanceTimersByTimeAsync(HELLO_WATCH_MS)
    expect(closed.list).not.toHaveBeenCalled()
  })
})
