import type { Database } from '../storage/database'
import {
  readSavedSession,
  SESSION_VERSION,
  type SavedSession,
  type SavedWindow
} from './session-state'

/** Where the last session is kept (table `session_state`, a single row). */
export class SessionStore {
  constructor(private readonly db: Database) {}

  load(): SavedSession | null {
    const row = this.db.prepare('SELECT data FROM session_state WHERE id = 1').get() as
      { data?: unknown } | undefined
    if (typeof row?.data !== 'string') return null
    try {
      return readSavedSession(JSON.parse(row.data))
    } catch (error) {
      console.warn('[session] The saved session could not be read; starting fresh:', error)
      return null
    }
  }

  save(session: SavedSession): void {
    this.db
      .prepare(
        `INSERT INTO session_state (id, data, saved_at) VALUES (1, ?, ?)
         ON CONFLICT(id) DO UPDATE SET data = excluded.data, saved_at = excluded.saved_at`
      )
      .run(JSON.stringify(session), Date.now())
  }

  clear(): void {
    this.db.exec('DELETE FROM session_state')
  }
}

/**
 * A window whose tabs are part of the session (TabManager). While the window
 * closes, `snapshot` keeps answering with its tabs as they were before the
 * first one closed.
 */
export interface SessionSource {
  snapshot(): SavedWindow
}

/** Saving waits this long after the last change (a burst of changes, one write). */
export const SESSION_SAVE_DELAY_MS = 1000

/**
 * Keeps the saved session up to date while the browser runs. Normal windows
 * register here; the private window never does. Closing one window of
 * several removes it; the last window to close stays saved (the browser is
 * quitting, and it is what the user wants back).
 */
export class SessionRecorder {
  private readonly windows = new Map<number, SessionSource>()
  private timer: NodeJS.Timeout | null = null
  private stopped = false

  constructor(
    private readonly store: Pick<SessionStore, 'save' | 'clear'>,
    /** The setting: restore the session at startup (off: nothing is kept). */
    private readonly enabled: () => boolean,
    private readonly delayMs = SESSION_SAVE_DELAY_MS
  ) {}

  add(windowId: number, source: SessionSource): void {
    this.windows.set(windowId, source)
    this.changed()
  }

  /** Something in a window changed (tabs, addresses, split view). */
  changed(): void {
    if (this.stopped || this.timer !== null) return
    this.timer = setTimeout(() => {
      this.timer = null
      this.save()
    }, this.delayMs)
    this.timer.unref()
  }

  /** The window closed: forgotten, unless it was the last one. */
  closed(windowId: number): void {
    if (!this.windows.has(windowId)) return
    if (this.windows.size > 1) this.windows.delete(windowId)
    this.save()
  }

  /** Writes now (also used when the app quits). */
  save(): void {
    if (this.stopped) return
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
    try {
      if (!this.enabled()) {
        this.store.clear()
        return
      }
      const windows = [...this.windows.values()]
        .map((source) => this.snapshotOf(source))
        .filter((saved) => saved.tabs.length > 0)
      if (windows.length === 0) this.store.clear()
      else this.store.save({ version: SESSION_VERSION, windows })
    } catch (error) {
      console.warn('[session] Saving the session failed:', error)
    }
  }

  /** The database is closing: a last write, then nothing more. */
  stop(): void {
    this.save()
    this.stopped = true
  }

  private snapshotOf(source: SessionSource): SavedWindow {
    try {
      return source.snapshot()
    } catch (error) {
      console.warn('[session] A window could not be saved:', error)
      return { tabs: [], activeIndex: 0, split: null }
    }
  }
}
