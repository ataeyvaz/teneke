import type { WebContents } from 'electron'
import { FILLED_PASSWORD_CHECK, LOGIN_WINDOW_MS, loginSite } from './login-watch'

/** Its own world (ad blocker 1000001, translation 1000002, site icons 1000004): nothing shared. */
const LOGIN_WORLD_ID = 1_000_003

const NAVIGATIONS = ['did-navigate', 'did-navigate-in-page'] as const

/** The parts of a WebContents the watcher uses (a fake in unit tests). */
export type WatchedContents = Pick<
  WebContents,
  'id' | 'isDestroyed' | 'getURL' | 'executeJavaScriptInIsolatedWorld' | 'on' | 'off'
>

export interface LoginWatcherOptions {
  /** Whether a suggestion may be shown for the site (not protected, not declined). */
  shouldSuggest: (site: string) => boolean
  /** The page moved on after a password was filled in: offer to protect `site`. */
  onSuggest: (site: string) => void
  now?: () => number
}

interface Watch {
  site: string
  /** When a filled password was seen; null while the page is still being asked. */
  filledAt: number | null
  /** The page moved on while it was still being asked. */
  movedEarly: boolean
  stop: () => void
}

/**
 * One window's login suggestion. After a click or Enter in a page, the page
 * is asked (in an isolated world) whether a password field is filled in; if
 * so and the same tab navigates within LOGIN_WINDOW_MS, the site is suggested
 * once. The navigation is listened for from the moment of the click: a form
 * sent with Enter often moves on before the page has answered. Errors (a page
 * that just closed) only mean no suggestion.
 */
export class LoginWatcher {
  private readonly watches = new Map<number, Watch>()
  private readonly checking = new Set<number>()
  private readonly now: () => number

  constructor(private readonly options: LoginWatcherOptions) {
    this.now = options.now ?? Date.now
  }

  /** A click / Enter in `contents`: is a password filled in right now? */
  check(contents: WatchedContents): void {
    const id = contents.id
    if (this.checking.has(id) || contents.isDestroyed()) return
    const site = siteOfContents(contents)
    if (site === null || !this.options.shouldSuggest(site)) return
    this.checking.add(id)
    const watch = this.watch(contents, site)
    contents
      .executeJavaScriptInIsolatedWorld(LOGIN_WORLD_ID, [{ code: FILLED_PASSWORD_CHECK }])
      .then((filled: unknown) => {
        // The page's answer is untrusted: only a real `true` counts.
        if (this.watches.get(id) !== watch) return
        if (filled !== true) {
          // An earlier filled password (still armed) keeps counting.
          if (watch.filledAt === null) this.forget(id)
          return
        }
        if (watch.movedEarly) {
          this.forget(id)
          this.suggest(site)
          return
        }
        watch.filledAt = this.now()
      })
      .catch(() => {
        // The page went away mid-check: nothing to suggest.
        if (this.watches.get(id) === watch && watch.filledAt === null) this.forget(id)
      })
      .finally(() => {
        this.checking.delete(id)
      })
  }

  /** The current watch of `contents` for `site`, created if there is none. */
  private watch(contents: WatchedContents, site: string): Watch {
    const id = contents.id
    const existing = this.watches.get(id)
    if (existing) {
      existing.site = site
      return existing
    }
    const moved = (): void => {
      const current = this.watches.get(id)
      if (current !== watch) return
      if (current.filledAt === null) {
        current.movedEarly = true
        return
      }
      this.forget(id)
      if (this.now() - current.filledAt <= LOGIN_WINDOW_MS) this.suggest(current.site)
    }
    const gone = (): void => {
      this.forget(id)
    }
    const watch: Watch = {
      site,
      filledAt: null,
      movedEarly: false,
      stop: () => {
        for (const name of NAVIGATIONS) contents.off(name as 'did-navigate', moved)
        contents.off('destroyed', gone)
      }
    }
    this.watches.set(id, watch)
    // Single-page apps change the address without loading a new page.
    for (const name of NAVIGATIONS) contents.on(name as 'did-navigate', moved)
    contents.on('destroyed', gone)
    return watch
  }

  private forget(id: number): void {
    const watch = this.watches.get(id)
    if (!watch) return
    this.watches.delete(id)
    watch.stop()
  }

  private suggest(site: string): void {
    if (this.options.shouldSuggest(site)) this.options.onSuggest(site)
  }
}

function siteOfContents(contents: WatchedContents): string | null {
  try {
    const url = new URL(contents.getURL())
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    return loginSite(url.hostname)
  } catch {
    return null
  }
}
