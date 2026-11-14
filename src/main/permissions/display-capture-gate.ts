/**
 * The only way a screen video can be granted: the browser UI asked main to
 * start a recording (trusted IPC), main opens this gate for that one UI view,
 * once, for a few seconds, for its own window's picture only. Websites never
 * get here: their session refuses every screen capture outright, and a gate
 * is only ever opened for a registered UI view's id. No Electron imports;
 * unit tested.
 */

/** How long an opened gate waits for the UI's capture request. */
export const DISPLAY_CAPTURE_GRANT_MS = 5000

export interface DisplayCaptureGrant {
  /** The window's own media source id (BaseWindow.getMediaSourceId()). */
  sourceId: string
  /** Include the system sound (Windows: everything the computer plays). */
  audio: boolean
}

interface Pending extends DisplayCaptureGrant {
  expiresAt: number
}

export class DisplayCaptureGate {
  private readonly pending = new Map<number, Pending>()

  constructor(private readonly now: () => number = Date.now) {}

  /** Lets the UI view `uiContentsId` capture its window once, shortly. */
  open(uiContentsId: number, grant: DisplayCaptureGrant): void {
    this.pending.set(uiContentsId, { ...grant, expiresAt: this.now() + DISPLAY_CAPTURE_GRANT_MS })
  }

  /** Withdraws an unused grant (recording ended or failed to start). */
  close(uiContentsId: number): void {
    this.pending.delete(uiContentsId)
  }

  /** The permission check before the request: is a grant waiting? (Not used up.) */
  isOpen(uiContentsId: number): boolean {
    return this.current(uiContentsId) !== null
  }

  /** The capture request itself: uses the grant up (one capture per start). */
  take(uiContentsId: number): DisplayCaptureGrant | null {
    const grant = this.current(uiContentsId)
    this.pending.delete(uiContentsId)
    return grant ? { sourceId: grant.sourceId, audio: grant.audio } : null
  }

  private current(uiContentsId: number): Pending | null {
    const grant = this.pending.get(uiContentsId)
    if (!grant) return null
    if (this.now() > grant.expiresAt) {
      this.pending.delete(uiContentsId)
      return null
    }
    return grant
  }
}
