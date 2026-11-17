/**
 * One window's password manager in the pages: offers to save a login after
 * it was sent, fills saved logins in, and asks for the master password (in
 * Teneke's own toolbar, never in the page) when the vault is locked.
 *
 * Saving: after a real click / Enter in a page (a person, not a script), the
 * filled-in login is read in an isolated world; when the same tab then moves
 * on, "save?" is offered. Filling: when a page of an origin with saved logins
 * shows a login field — automatically for one account, by choice for more.
 */
import type { WebContents } from 'electron'
import type { PasswordPrompt, SaveAnswer, VaultAttempt } from '@shared/passwords'
import { loginOrigin, originLabel } from './login-origin'
import {
  HAS_LOGIN_FIELD,
  PASSWORDS_WORLD_ID,
  READ_LOGIN,
  fillScript,
  parseReadLogin
} from './page-scripts'
import type { Vault } from './Vault'

/** A login read in a page counts this long; the page must move on within it. */
export const LOGIN_WINDOW_MS = 2 * 60 * 1000
/** A user name typed on the first step of a two-step login is kept this long. */
export const USERNAME_STEP_MS = 5 * 60 * 1000
/** Second look for a login form after the page loaded. */
export const LATE_FORM_MS = 1500

export type PageContents = Pick<
  WebContents,
  'id' | 'isDestroyed' | 'getURL' | 'executeJavaScriptInIsolatedWorld' | 'on'
>

export interface Login {
  origin: string
  username: string
  password: string
}

export interface PasswordBarOptions {
  vault: Pick<
    Vault,
    'state' | 'hasSavedFor' | 'accountsFor' | 'compare' | 'save' | 'isNever' | 'setNever' | 'unlock'
  >
  /** False in private windows: nothing is saved there (filling still works). */
  canSave: boolean
  /** Shows the prompt in this window's toolbar (null hides it). */
  send: (prompt: PasswordPrompt | null) => void
  /** "Save" without a vault: keep the login and open the settings to create one. */
  saveWithoutVault: (login: Login) => void
  now?: () => number
}

interface Shown {
  view: PasswordPrompt
  contentsId: number
  login: Login | null
}

interface Pending {
  login: Login
  at: number
}

export class PasswordBar {
  private shown: Shown | null = null
  private readonly pages = new Map<number, PageContents>()
  private readonly pending = new Map<number, Pending>()
  private readonly reading = new Set<number>()
  /** The page moved on while its login was still being read. */
  private readonly movedEarly = new Set<number>()
  private readonly usernames = new Map<number, { origin: string; username: string; at: number }>()
  /** "✕" on an unlock / choose prompt: not asked again on that page. */
  private readonly dismissedAt = new Map<number, string>()
  private readonly now: () => number

  constructor(private readonly options: PasswordBarOptions) {
    this.now = options.now ?? Date.now
  }

  /** A tab's page: offers after logins, fills on login pages. */
  attach(contents: PageContents): void {
    const id = contents.id
    this.pages.set(id, contents)
    const moved = (): void => {
      this.pageMoved(contents)
    }
    contents.on('did-navigate', moved)
    contents.on('did-navigate-in-page', moved)
    contents.on('dom-ready', () => {
      void this.fillPage(contents)
    })
    contents.on('did-finish-load', () => {
      void this.fillPage(contents)
      // Pages that draw their login form with scripts, a moment later.
      setTimeout(() => {
        void this.fillPage(contents)
      }, LATE_FORM_MS)
    })
    contents.on('destroyed', () => {
      this.pages.delete(id)
      this.pending.delete(id)
      this.usernames.delete(id)
      this.movedEarly.delete(id)
      this.dismissedAt.delete(id)
      if (this.shown?.contentsId === id) this.show(null)
    })
  }

  /** A real click / Enter in a page: read what is filled in. */
  noteInput(contents: PageContents): void {
    if (!this.options.canSave || contents.isDestroyed()) return
    const id = contents.id
    const origin = loginOrigin(contents.getURL())
    if (origin === null || this.reading.has(id) || this.options.vault.isNever(origin)) return
    this.reading.add(id)
    this.movedEarly.delete(id)
    contents
      .executeJavaScriptInIsolatedWorld(PASSWORDS_WORLD_ID, [{ code: READ_LOGIN }])
      .then((raw: unknown) => {
        const read = parseReadLogin(raw)
        if (read === null) return
        if (read.kind === 'username') {
          this.usernames.set(id, { origin, username: read.username, at: this.now() })
          return
        }
        let username = read.username
        const step = this.usernames.get(id)
        if (username === '' && step?.origin === origin && this.now() - step.at < USERNAME_STEP_MS) {
          username = step.username
        }
        const login = { origin, username, password: read.password }
        if (this.movedEarly.delete(id)) this.offer(id, login)
        else this.pending.set(id, { login, at: this.now() })
      })
      .catch(() => {
        // The page went away mid-read: nothing to offer.
      })
      .finally(() => {
        this.reading.delete(id)
      })
  }

  /** The answer to "save the password?". */
  answerSave(answer: SaveAnswer): boolean {
    const shown = this.shown
    if (shown?.view.kind !== 'save' || shown.login === null) return false
    const login = shown.login
    this.show(null)
    if (answer === 'never') {
      this.options.vault.setNever(login.origin, true)
    } else if (answer === 'save') {
      if (this.options.vault.state() === 'none') this.options.saveWithoutVault(login)
      else this.options.vault.save(login.origin, login.username, login.password)
    }
    return true
  }

  /** The master password typed in the toolbar: opens the vault and fills the page. */
  async unlockAndFill(password: string): Promise<VaultAttempt> {
    const shown = this.shown
    const result = await this.options.vault.unlock(password)
    if (result.ok && shown?.view.kind === 'unlock' && this.shown === shown) {
      this.show(null)
      const contents = this.pages.get(shown.contentsId)
      if (contents) await this.fillPage(contents)
    }
    return result
  }

  /** Which account to fill (several saved for the page). */
  choose(accountId: number): boolean {
    const shown = this.shown
    if (shown?.view.kind !== 'choose') return false
    const contents = this.pages.get(shown.contentsId)
    this.show(null)
    if (!contents || contents.isDestroyed()) return false
    const origin = loginOrigin(contents.getURL())
    const account =
      origin === null
        ? undefined
        : this.options.vault.accountsFor(origin).find((a) => a.id === accountId)
    if (!account) return false
    void this.fill(contents, origin ?? '', account.username, account.password)
    return true
  }

  dismiss(): void {
    const shown = this.shown
    const contents = shown ? this.pages.get(shown.contentsId) : undefined
    if (shown && shown.view.kind !== 'save' && contents && !contents.isDestroyed()) {
      this.dismissedAt.set(shown.contentsId, contents.getURL())
    }
    this.show(null)
  }

  /** The vault opened / locked elsewhere (settings, Windows lock). */
  vaultChanged(): void {
    const shown = this.shown
    if (shown === null) return
    const state = this.options.vault.state()
    if (shown.view.kind === 'unlock' && state === 'unlocked') {
      this.show(null)
      const contents = this.pages.get(shown.contentsId)
      if (contents) void this.fillPage(contents)
    } else if (shown.view.kind === 'choose' && state !== 'unlocked') {
      this.show(null)
    }
  }

  /** Sent again after the UI reloaded. */
  current(): PasswordPrompt | null {
    return this.shown?.view ?? null
  }

  private pageMoved(contents: PageContents): void {
    const id = contents.id
    // A prompt for another page of this tab is out of date.
    if (this.shown?.contentsId === id && this.shown.view.kind !== 'save') this.show(null)
    if (this.reading.has(id)) {
      this.movedEarly.add(id)
      return
    }
    const pending = this.pending.get(id)
    this.pending.delete(id)
    if (pending && this.now() - pending.at < LOGIN_WINDOW_MS) this.offer(id, pending.login)
    // A single-page app shows its login form without loading a page.
    void this.fillPage(contents)
  }

  private offer(contentsId: number, login: Login): void {
    const vault = this.options.vault
    if (vault.isNever(login.origin)) return
    const comparison = vault.compare(login.origin, login.username, login.password)
    if (comparison === 'same') return
    this.show(
      {
        kind: 'save',
        site: originLabel(login.origin),
        username: login.username,
        update: comparison === 'changed'
      },
      contentsId,
      login
    )
  }

  /** On a page with a login field: fill, ask which account, or ask to unlock. */
  private async fillPage(contents: PageContents): Promise<void> {
    if (contents.isDestroyed()) return
    const pageUrl = contents.getURL()
    const origin = loginOrigin(pageUrl)
    const vault = this.options.vault
    if (origin === null || !vault.hasSavedFor(origin)) return
    if (this.shown?.view.kind === 'save' && this.shown.contentsId === contents.id) return
    let hasField: unknown
    try {
      hasField = await contents.executeJavaScriptInIsolatedWorld(PASSWORDS_WORLD_ID, [
        { code: HAS_LOGIN_FIELD }
      ])
    } catch {
      return
    }
    if (hasField !== true || contents.isDestroyed() || contents.getURL() !== pageUrl) return
    const dismissed = this.dismissedAt.get(contents.id) === pageUrl
    if (vault.state() !== 'unlocked') {
      if (dismissed) return
      this.show({ kind: 'unlock', site: originLabel(origin) }, contents.id, null)
      return
    }
    const accounts = vault.accountsFor(origin)
    const [only] = accounts
    if (accounts.length === 1 && only) {
      await this.fill(contents, origin, only.username, only.password)
    } else if (accounts.length > 1 && !dismissed) {
      this.show(
        {
          kind: 'choose',
          site: originLabel(origin),
          accounts: accounts.map((a) => ({ id: a.id, username: a.username }))
        },
        contents.id,
        null
      )
    }
  }

  private async fill(
    contents: PageContents,
    origin: string,
    username: string,
    password: string
  ): Promise<void> {
    if (contents.isDestroyed() || loginOrigin(contents.getURL()) !== origin) return
    try {
      await contents.executeJavaScriptInIsolatedWorld(PASSWORDS_WORLD_ID, [
        { code: fillScript(origin, username, password) }
      ])
    } catch (error) {
      // Only the error's name: the script it ran carries the password.
      console.warn('[passwords] Filling failed:', error instanceof Error ? error.name : 'unknown')
    }
  }

  private show(view: PasswordPrompt | null, contentsId = 0, login: Login | null = null): void {
    const before = this.shown
    // The same question again (a page looked at twice): keep what is typed in the bar.
    if (
      view !== null &&
      before !== null &&
      before.contentsId === contentsId &&
      JSON.stringify(before.view) === JSON.stringify(view)
    ) {
      return
    }
    this.shown = view === null ? null : { view, contentsId, login }
    this.options.send(view)
  }
}
