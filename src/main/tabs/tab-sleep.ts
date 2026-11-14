/**
 * Tab sleeping ("Kullanılmayan sekmeleri uyut"): a tab nobody looked at for a
 * while gives its memory back. Its history (addresses, form contents, scroll
 * positions) is kept and restored when the tab is opened again.
 *
 * Never put to sleep (it would lose something the user cares about):
 * a tab on screen, one playing sound, one in fullscreen, one showing the
 * error page, one still loading, one the user typed into since it loaded
 * (an unsent form or message), one that was let use the camera or the
 * microphone (a call), and pages that are not websites.
 */

export interface SleepCandidate {
  /** On screen (active tab or a pane of the split view). */
  shown: boolean
  /** When it was last on screen (ms since epoch). */
  hiddenSince: number
  audible: boolean
  fullscreen: boolean
  hasError: boolean
  loading: boolean
  /** The user typed into the page since it was loaded. */
  typedInto: boolean
  /** The page was let use the camera or microphone (it may be in a call). */
  usingMedia: boolean
  url: string
}

/** Environment variable with a threshold in ms (e2e tests; ignored when packaged). */
export const TAB_SLEEP_TEST_ENV = 'TENEKE_E2E_TAB_SLEEP_MS'

export function shouldSleep(tab: SleepCandidate, now: number, afterMs: number): boolean {
  if (afterMs <= 0 || tab.shown) return false
  if (tab.audible || tab.fullscreen || tab.hasError || tab.loading || tab.typedInto) return false
  if (tab.usingMedia) return false
  if (!/^https?:\/\//i.test(tab.url)) return false
  return now - tab.hiddenSince >= afterMs
}

/** Key presses that change a page's content (not shortcuts or navigation keys). */
export function isTypingInput(input: {
  type: string
  key: string
  control: boolean
  meta: boolean
  alt: boolean
}): boolean {
  if (input.type !== 'keyDown' || input.control || input.meta || input.alt) return false
  return input.key.length === 1 || input.key === 'Backspace' || input.key === 'Delete'
}

/** Threshold in ms from the setting, or the e2e override. */
export function sleepThresholdMs(
  minutes: number,
  isPackaged: boolean,
  env: Record<string, string | undefined>
): number {
  // "Never" always wins, also over the test override.
  if (minutes <= 0) return 0
  const raw = env[TAB_SLEEP_TEST_ENV]
  if (!isPackaged && raw !== undefined) {
    const ms = Number(raw)
    if (Number.isFinite(ms) && ms > 0) return ms
  }
  return minutes * 60_000
}
