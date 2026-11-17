/**
 * Password manager: shared types and limits. Types only (the sandboxed
 * preload bundles it); validation lives in src/main/ipc (zod).
 *
 * Owner decisions 2026-11-17 (docs/SIFRE-YONETICISI.md §0): vault encrypted
 * with a master password (asked when first needed, open until Teneke closes
 * or Windows locks), recovery code, automatic filling, never on the clipboard.
 */

/** none: no vault yet. locked: saved passwords cannot be read. unlocked: filling works. */
export type VaultState = 'none' | 'locked' | 'unlocked'

/** Shortest master password (owner decision 2026-11-17). */
export const MIN_MASTER_PASSWORD_LENGTH = 12
export const MAX_MASTER_PASSWORD_LENGTH = 256
/** Longest user name / site password stored. */
export const MAX_USERNAME_LENGTH = 512
export const MAX_SITE_PASSWORD_LENGTH = 1024

/** One saved login as the list shows it (the password only on request). */
export interface PasswordEntry {
  id: number
  /** "https://example.com" (the exact origin the login was saved on). */
  origin: string
  username: string
}

/** The vault answer to a password: done, or wrong (and how long to wait before the next try). */
export type VaultAttempt = { ok: true } | { ok: false; retryInMs: number }

/** Setting up / recovering: the recovery code to write down, or why not. */
export type RecoveryCodeResult =
  | { ok: true; recoveryCode: string }
  | { ok: false; retryInMs: number; reason: 'wrong' | 'weak' | 'exists' }

/** Changing the master password. */
export type ChangePasswordResult =
  { ok: true } | { ok: false; retryInMs: number; reason: 'wrong' | 'weak' }

/** The saved logins list, opened with the master password. */
export type PasswordListResult =
  { ok: true; entries: PasswordEntry[]; neverSites: string[] } | { ok: false; retryInMs: number }

/** What the password bar in the toolbar shows for the active page. */
export type PasswordPrompt =
  /** After a login: "save the password for `site`?" (`update`: the account had another one). */
  | { kind: 'save'; site: string; username: string; update: boolean }
  /** The page has saved logins but the vault is locked. */
  | { kind: 'unlock'; site: string }
  /** More than one saved account for the page: which one to fill. */
  | { kind: 'choose'; site: string; accounts: { id: number; username: string }[] }

export const SAVE_ANSWERS = ['save', 'never', 'dismiss'] as const
export type SaveAnswer = (typeof SAVE_ANSWERS)[number]

/** Result of importing a Chrome / Google Password Manager CSV file. */
export interface ImportResult {
  added: number
  updated: number
  skipped: number
  cancelled: boolean
}

/** An import and the list after it. */
export interface ImportOutcome {
  result: ImportResult
  list: PasswordListResult
}

/** Typed to confirm "delete the vault with every password" (second confirmation). */
export const RESET_CONFIRMATION = 'SIL'
