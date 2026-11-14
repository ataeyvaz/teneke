/**
 * Pop-up blocker for one tab. Electron does not block pop-ups by itself
 * (measured 2026-11-12: a page could open any number of windows on load), so
 * we follow Chrome's rule: a page may open a pop-up only shortly after the
 * user clicked or pressed a key in it, and one click buys one pop-up.
 */

/** How long a click/key press lets the page open a pop-up (Chrome: 5 s). */
export const USER_ACTIVATION_MS = 5_000

/** Input events that count as "the user did something" in the page. */
const ACTIVATING_INPUT = new Set([
  'mouseDown',
  'mouseUp',
  'rawKeyDown',
  'keyDown',
  'touchEnd',
  'gestureTap',
  'pointerDown',
  'pointerUp'
])

export function isActivatingInput(type: string): boolean {
  return ACTIVATING_INPUT.has(type)
}

/**
 * A site the user allowed pop-ups for may open them without a click, but not
 * without end: at most this many per time window (a runaway page is not a need).
 */
export const ALLOWED_SITE_POPUPS = 10
export const ALLOWED_SITE_WINDOW_MS = 10_000

export class PopupGate {
  private activatedAt = Number.NEGATIVE_INFINITY
  private used = true
  /** Times of the latest pop-ups opened without a click (allowed sites). */
  private unprompted: number[] = []

  /** A pop-up without a click, on a site the user allowed pop-ups for. */
  tryOpenAllowed(now: number): boolean {
    this.unprompted = this.unprompted.filter((at) => now - at < ALLOWED_SITE_WINDOW_MS)
    if (this.unprompted.length >= ALLOWED_SITE_POPUPS) return false
    this.unprompted.push(now)
    return true
  }

  /** The user clicked / pressed a key in the page. */
  noteActivation(now: number): void {
    this.activatedAt = now
    this.used = false
  }

  /** May the page open a pop-up now? A granted pop-up uses up the activation. */
  tryOpen(now: number): boolean {
    if (this.used || now - this.activatedAt > USER_ACTIVATION_MS) return false
    this.used = true
    return true
  }
}
