import type { WebContents } from 'electron'
import { PAGE_TEXT_WORLD_ID, READ_PAGE_TEXT, pageTextFrom } from './page-text'

/** After loading, pages are read once things have settled. */
export const READ_DELAY_MS = 2500

export interface PageTextRecorderOptions {
  /** Whether this page's text may be kept (setting, private sites). */
  allowed: (pageUrl: string) => boolean
  /** Stores the text (only for addresses in the history). */
  save: (pageUrl: string, title: string, text: string) => void
}

type RecordedContents = Pick<
  WebContents,
  'isDestroyed' | 'getURL' | 'getTitle' | 'executeJavaScriptInIsolatedWorld' | 'on'
>

/** Keeps the text of the pages a normal window shows (searching the history). */
export class PageTextRecorder {
  constructor(private readonly options: PageTextRecorderOptions) {}

  attach(contents: RecordedContents): void {
    contents.on('did-finish-load', () => {
      const pageUrl = contents.getURL()
      setTimeout(() => {
        void this.read(contents, pageUrl)
      }, READ_DELAY_MS)
    })
  }

  private async read(contents: RecordedContents, pageUrl: string): Promise<void> {
    if (contents.isDestroyed() || contents.getURL() !== pageUrl) return
    if (!this.options.allowed(pageUrl)) return
    try {
      const raw: unknown = await contents.executeJavaScriptInIsolatedWorld(PAGE_TEXT_WORLD_ID, [
        { code: READ_PAGE_TEXT }
      ])
      const text = pageTextFrom(raw)
      if (text === null || contents.isDestroyed() || contents.getURL() !== pageUrl) return
      this.options.save(pageUrl, contents.getTitle(), text)
    } catch {
      // The page went away while being read: nothing to keep.
    }
  }
}
