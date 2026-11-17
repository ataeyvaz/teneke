/**
 * What the settings panel may do with the vault. The saved logins list is a
 * "view": opening it always asks for the master password (even when the vault
 * is open for filling: someone else may be at the computer), and the view's
 * permission ends when the list closes, the vault locks, or after VIEW_MS.
 * Reveal / edit / delete / import work only inside an open view.
 */
import {
  type ChangePasswordResult,
  type ImportResult,
  type PasswordListResult,
  type RecoveryCodeResult,
  type VaultAttempt,
  type VaultState
} from '@shared/passwords'
import { importItems, MAX_IMPORT_BYTES } from './csv-import'
import type { Login } from './PasswordBar'
import type { Vault } from './Vault'

/** An open saved logins list stays usable this long. */
export const VIEW_MS = 10 * 60 * 1000

export interface PasswordServiceOptions {
  /** The OS file dialog + reading the chosen file (null: cancelled; throws: unreadable). */
  readImportFile: (parent: unknown) => Promise<string | null>
  now?: () => number
}

export class PasswordService {
  /** Open views (key: the window's UI targets object) and when they end. */
  private readonly views = new WeakMap<object, { until: number; generation: number }>()
  /** Grows each time the vault locks: views opened before stop working. */
  private generation = 0
  /** "Save" was chosen before a vault existed: saved once the vault is created. */
  private held: Login | null = null
  private readonly now: () => number

  constructor(
    private readonly vault: Vault,
    private readonly options: PasswordServiceOptions
  ) {
    this.now = options.now ?? Date.now
    vault.onChange(() => {
      if (vault.state() !== 'unlocked') this.generation++
    })
  }

  state(): VaultState {
    return this.vault.state()
  }

  holdLogin(login: Login): void {
    this.held = login
  }

  async setup(password: string): Promise<RecoveryCodeResult> {
    const result = await this.vault.setup(password)
    if (result.ok && this.held !== null) {
      this.vault.save(this.held.origin, this.held.username, this.held.password)
    }
    this.held = null
    return result
  }

  unlock(password: string): Promise<VaultAttempt> {
    return this.vault.unlock(password)
  }

  lock(): void {
    this.vault.lock()
  }

  recover(code: string, password: string): Promise<RecoveryCodeResult> {
    return this.vault.recover(code, password)
  }

  changePassword(current: string, next: string): Promise<ChangePasswordResult> {
    return this.vault.changePassword(current, next)
  }

  reset(): void {
    this.held = null
    this.vault.reset()
  }

  /** Opens a view: the master password is checked every time. */
  async list(viewer: object, password: string): Promise<PasswordListResult> {
    const attempt = await this.vault.unlock(password)
    if (!attempt.ok) {
      this.views.delete(viewer)
      return attempt
    }
    this.views.set(viewer, { until: this.now() + VIEW_MS, generation: this.generation })
    return this.entries()
  }

  reveal(viewer: object, id: number): string | null {
    return this.viewing(viewer) ? this.vault.reveal(id) : null
  }

  update(viewer: object, id: number, username: string, password: string): boolean {
    return this.viewing(viewer) && this.vault.update(id, username, password)
  }

  remove(viewer: object, id: number): boolean {
    return this.viewing(viewer) && this.vault.remove(id)
  }

  removeNever(viewer: object, origin: string): boolean {
    if (!this.viewing(viewer)) return false
    this.vault.setNever(origin, false)
    return true
  }

  /** The list again (after a change), only inside an open view. */
  refresh(viewer: object): PasswordListResult {
    return this.viewing(viewer) ? this.entries() : { ok: false, retryInMs: 0 }
  }

  async importFile(viewer: object, parent: unknown): Promise<ImportResult | null> {
    if (!this.viewing(viewer)) return null
    let text: string | null
    try {
      text = await this.options.readImportFile(parent)
    } catch (error) {
      console.warn('[passwords] The passwords file could not be read:', error)
      return { added: 0, updated: 0, skipped: 0, cancelled: false }
    }
    if (text === null) return { added: 0, updated: 0, skipped: 0, cancelled: true }
    const parsed = text.length > MAX_IMPORT_BYTES ? null : importItems(text)
    if (parsed === null) return { added: 0, updated: 0, skipped: 0, cancelled: false }
    // The view may have ended while the dialog was open.
    if (!this.viewing(viewer)) return null
    const counts = this.vault.importMany(parsed.items)
    return { ...counts, skipped: counts.skipped + parsed.skipped, cancelled: false }
  }

  endView(viewer: object): void {
    this.views.delete(viewer)
  }

  private viewing(viewer: object): boolean {
    const view = this.views.get(viewer)
    if (view === undefined) return false
    if (
      this.vault.state() !== 'unlocked' ||
      view.generation !== this.generation ||
      this.now() > view.until
    ) {
      this.views.delete(viewer)
      return false
    }
    return true
  }

  private entries(): PasswordListResult {
    return { ok: true, entries: this.vault.list(), neverSites: this.vault.neverSites() }
  }
}
