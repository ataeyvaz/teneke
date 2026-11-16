/**
 * Windows Hello (passkey) dialog rules. Pure, no Electron imports.
 *
 * Measured 2026-11-14 (Electron 45, plain Electron and Chrome alike, Windows
 * 11 build 22000): when a site asks for a passkey, the "Windows Security"
 * dialog opens 2.5–6 s later *behind* the browser window and never takes the
 * focus, so the user sees nothing happen. Electron tells the main process
 * nothing about passkey requests (no permission request, no event). What does
 * work: when our window gives up the focus, Windows activates the window
 * right behind it — the dialog. So after a click or Enter in a page we watch
 * the window list for a short while (HelloDialogWatcher).
 */

/**
 * How long after a click / Enter in a page the window list is watched. The
 * dialog was seen up to ~8 s after the click on a busy machine.
 */
export const HELLO_WATCH_MS = 15_000
/** Time between two looks at the window list. */
export const HELLO_POLL_MS = 1000

/**
 * The dialog's window title, which is all Electron can see of it. It follows
 * the Windows display language; a language missing (or spelled differently)
 * here only means the dialog is not brought forward, as before. Verified on
 * this computer: Turkish. The others are Windows' usual names for "Windows
 * Security" in those languages, not checked on a machine.
 */
export const HELLO_DIALOG_TITLES: ReadonlySet<string> = new Set([
  'Windows Güvenliği',
  'Windows Security',
  'Windows-Sicherheit',
  'Sécurité Windows',
  'Seguridad de Windows',
  'Sicurezza di Windows',
  'Segurança do Windows',
  'Windows-beveiliging',
  'Zabezpieczenia Windows',
  'Безопасность Windows',
  'Windows セキュリティ',
  'Windows 보안'
])

export interface ListedWindow {
  /** desktopCapturer source id: "window:<handle>:<n>". */
  id: string
  /** Window title. Only compared; never stored, logged or sent anywhere. */
  name: string
}

/** The window handle inside a source id, or null when it is not a window id. */
export function windowHandleOf(sourceId: string): string | null {
  const match = /^window:(\d+):\d+$/.exec(sourceId)
  return match?.[1] ?? null
}

/**
 * The handle of a Windows Hello dialog sitting directly behind our window, or
 * null. `windows` is front-to-back. "Directly behind" matters twice: that is
 * where the dialog opens, and it is the window Windows activates when ours
 * lets go of the focus — any other window in between would get it instead.
 */
export function helloDialogBehind(
  windows: readonly ListedWindow[],
  ownSourceId: string
): string | null {
  const own = windowHandleOf(ownSourceId)
  if (own === null) return null
  const index = windows.findIndex((entry) => windowHandleOf(entry.id) === own)
  const behind = index === -1 ? undefined : windows[index + 1]
  if (!behind || !HELLO_DIALOG_TITLES.has(behind.name)) return null
  return windowHandleOf(behind.id)
}

const WATCHED_KEYS = new Set(['Enter', ' '])

/**
 * Does this input in a page start a watch? Clicks, taps and Enter / Space
 * (what presses a "Sign in" button) — not typing or scrolling, so ordinary
 * use does not keep the watch running.
 */
export function startsHelloWatch(type: string, key: string | undefined): boolean {
  if (type === 'mouseDown' || type === 'gestureTap' || type === 'touchEnd') return true
  return type === 'rawKeyDown' && key !== undefined && WATCHED_KEYS.has(key)
}
