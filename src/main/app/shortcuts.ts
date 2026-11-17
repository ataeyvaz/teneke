import type { Input, WebContents } from 'electron'

type TabDigit = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9

/** Browser actions reachable by keyboard, whichever view has the focus. */
export type ShortcutAction =
  | 'back'
  | 'forward'
  | 'reload'
  | 'reloadIgnoringCache'
  | 'stop'
  | 'focusAddress'
  | 'newTab'
  | 'closeTab'
  | 'reopenClosedTab'
  | 'nextTab'
  | 'previousTab'
  | 'help'
  | 'history'
  /** Ctrl+D: bookmark the page (or remove its bookmark). */
  | 'bookmark'
  /** Ctrl+Shift+O: the bookmarks page. */
  | 'bookmarks'
  /** Ctrl+Shift+B: bookmark bar always / on new tabs only. */
  | 'bookmarkBar'
  /** Ctrl+Shift+N: a new private window. */
  | 'privateWindow'
  /** Ctrl+Shift+H: the hidden tabs list. */
  | 'hiddenTabs'
  /** Ctrl+Shift+Delete: the fire button's dialog. */
  | 'fire'
  /** Ctrl+F: find in page. */
  | 'find'
  /** Ctrl+P: print the page. */
  | 'print'
  /** F9: reader mode (with reading aloud). */
  | 'reader'
  /** Ctrl + / Ctrl - / Ctrl+0: zoom. */
  | 'zoomIn'
  | 'zoomOut'
  | 'zoomReset'
  /** Ctrl+1..8: that tab; Ctrl+9: the last tab. */
  | `selectTab${TabDigit}`

/** The parts of Electron's keyboard Input we look at (keeps this testable). */
export type ShortcutInput = Pick<Input, 'type' | 'key' | 'control' | 'alt' | 'shift' | 'meta'>

/** Maps a key press to a browser action, or null if it is not one of ours. */
export function shortcutOf(input: ShortcutInput): ShortcutAction | null {
  if (input.type !== 'keyDown' || input.meta) return null
  const key = input.key.toLowerCase()

  if (input.alt && !input.control && !input.shift) {
    if (key === 'arrowleft') return 'back'
    if (key === 'arrowright') return 'forward'
    if (key === 'd') return 'focusAddress'
    return null
  }
  if (input.alt) return null

  if (input.control) {
    // "+" needs Shift on many keyboards (Turkish: Shift+4); "=" is next to it on US ones.
    if (key === '+' || key === '=') return 'zoomIn'
    if (key === 'r' || key === 'f5')
      return input.shift || key === 'f5' ? 'reloadIgnoringCache' : 'reload'
    if (input.shift) {
      if (key === 't') return 'reopenClosedTab'
      if (key === 'tab') return 'previousTab'
      if (key === 'o') return 'bookmarks'
      if (key === 'n') return 'privateWindow'
      if (key === 'h') return 'hiddenTabs'
      if (key === 'b') return 'bookmarkBar'
      if (key === 'delete') return 'fire'
      return null
    }
    if (key === 'l') return 'focusAddress'
    if (key === 'h') return 'history'
    if (key === 'd') return 'bookmark'
    if (key === 'f') return 'find'
    if (key === 'p') return 'print'
    if (key === '-') return 'zoomOut'
    if (key === '0') return 'zoomReset'
    if (key === 't') return 'newTab'
    if (key === 'w' || key === 'f4') return 'closeTab'
    if (key === 'tab' || key === 'pagedown') return 'nextTab'
    if (key === 'pageup') return 'previousTab'
    if (/^[1-9]$/.test(key)) return `selectTab${key}` as `selectTab${TabDigit}`
    return null
  }

  if (input.shift) return null
  if (key === 'f5') return 'reload'
  if (key === 'f6') return 'focusAddress'
  if (key === 'f1') return 'help'
  if (key === 'f9') return 'reader'
  if (key === 'escape') return 'stop'
  return null
}

/** The digit of a `selectTabN` action, or null for other actions. */
export function tabDigitOf(action: ShortcutAction): number | null {
  const match = /^selectTab([1-9])$/.exec(action)
  return match ? Number(match[1]) : null
}

/**
 * Actions that must not repeat while the key is held down: holding Ctrl+W
 * would otherwise close tab after tab.
 */
const NO_REPEAT = new Set<ShortcutAction>(['newTab', 'closeTab', 'reopenClosedTab'])

/**
 * Handles shortcuts for a view before the page sees the key. Keys that are not
 * ours pass through untouched. Esc only counts while a page is loading, so
 * pages (and fullscreen exit) keep their own Esc behaviour otherwise.
 */
export function attachShortcuts(
  contents: WebContents,
  run: (action: ShortcutAction) => void
): void {
  contents.on('before-input-event', (event, input) => {
    const action = shortcutOf(input)
    if (!action) return
    if (action === 'stop' && !contents.isLoading()) return
    event.preventDefault()
    if (input.isAutoRepeat && NO_REPEAT.has(action)) return
    run(action)
  })
}
