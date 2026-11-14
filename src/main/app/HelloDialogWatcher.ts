import { desktopCapturer, type BaseWindow } from 'electron'
import { HELLO_POLL_MS, HELLO_WATCH_MS, helloDialogBehind, type ListedWindow } from './hello-dialog'

type ListWindows = () => Promise<ListedWindow[]>

/** Titles and handles only: no thumbnails, no icons, nothing is captured. */
const listWindows: ListWindows = () =>
  desktopCapturer.getSources({
    types: ['window'],
    thumbnailSize: { width: 0, height: 0 },
    fetchWindowIcons: false
  })

/**
 * Brings the Windows Hello (passkey) dialog to the front when it opens behind
 * the browser window (see hello-dialog.ts for the measurements). Windows only.
 *
 * After a click / Enter in a page it looks at the window list once a second
 * for a few seconds. Our window lets go of the focus only when all of this
 * holds: it has the focus, the window directly behind it carries the dialog's
 * title, and we have not already yielded to that same dialog (if the user
 * deliberately clicked back into the browser, it is left alone).
 */
export class HelloDialogWatcher {
  private deadline = 0
  private timer: NodeJS.Timeout | null = null
  private looking = false
  private disposed = false
  private readonly yieldedTo = new Set<string>()

  constructor(
    private readonly window: BaseWindow,
    private readonly list: ListWindows = listWindows,
    private readonly now: () => number = Date.now
  ) {}

  /** The user clicked or pressed Enter in a page: watch for a while. */
  noteActivation(): void {
    if (this.disposed) return
    this.deadline = this.now() + HELLO_WATCH_MS
    this.schedule()
  }

  dispose(): void {
    this.disposed = true
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }

  private gone(): boolean {
    return this.disposed || this.window.isDestroyed()
  }

  private schedule(): void {
    if (this.timer !== null || this.disposed) return
    this.timer = setTimeout(() => {
      this.timer = null
      void this.look()
    }, HELLO_POLL_MS)
  }

  private async look(): Promise<void> {
    if (this.disposed || this.looking || this.window.isDestroyed()) return
    if (this.now() > this.deadline) return
    this.looking = true
    try {
      // Not in front: nothing to fix, and no reason to read the window list.
      if (this.window.isFocused()) {
        const windows = await this.list()
        // Closed or left while the list was being read.
        if (this.gone() || !this.window.isFocused()) return
        const dialog = helloDialogBehind(windows, this.window.getMediaSourceId())
        if (dialog !== null && !this.yieldedTo.has(dialog)) {
          this.yieldedTo.add(dialog)
          console.info(
            '[passkey] Windows Hello dialog opened behind the window; bringing it forward'
          )
          // Windows activates the window right behind ours: the dialog.
          this.window.blur()
          this.deadline = 0
          return
        }
      }
    } catch (error) {
      console.warn('[passkey] Could not look for the Windows Hello dialog:', error)
      this.deadline = 0
      return
    } finally {
      this.looking = false
    }
    this.schedule()
  }
}
