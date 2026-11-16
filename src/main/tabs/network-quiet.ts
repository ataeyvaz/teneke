/**
 * When a page has really finished loading. Chromium says "loaded" once the
 * document and its first resources are in; web apps (WhatsApp Web, Gmail)
 * fetch most of their content after that, so the load indicator turned green
 * too early (owner report 2026-11-12). The indicator now waits until the
 * page's requests have been quiet for a moment, but never longer than a cap
 * (some pages poll forever).
 */

/** No request for this long counts as quiet. */
export const QUIET_MS = 800
/** Green at the latest this long after Chromium's "loaded". */
export const MAX_SETTLE_MS = 10_000

/**
 * How long to wait before the page counts as settled: 0 = settled now.
 * `stoppedAt`: Chromium's "loaded"; `lastActivity`: the page's latest
 * request event (null: none seen).
 */
export function settleDelay(now: number, stoppedAt: number, lastActivity: number | null): number {
  const capLeft = stoppedAt + MAX_SETTLE_MS - now
  if (capLeft <= 0) return 0
  if (lastActivity === null) return 0
  const quietLeft = lastActivity + QUIET_MS - now
  if (quietLeft <= 0) return 0
  return Math.min(quietLeft, capLeft)
}

/** The latest request event per page (web contents id), memory only. */
export class NetworkActivity {
  private readonly last = new Map<number, number>()

  constructor(private readonly now: () => number = Date.now) {}

  /** A request of this page started, finished or failed (-1 or undefined: no page). */
  touch(contentsId: number | undefined): void {
    if (contentsId === undefined || contentsId < 0) return
    this.last.set(contentsId, this.now())
  }

  lastActivity(contentsId: number): number | null {
    return this.last.get(contentsId) ?? null
  }

  forget(contentsId: number): void {
    this.last.delete(contentsId)
  }
}
