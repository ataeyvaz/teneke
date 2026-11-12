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

export class PopupGate {
  private activatedAt = Number.NEGATIVE_INFINITY
  private used = true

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
