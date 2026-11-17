/**
 * The password vault (docs/SIFRE-YONETICISI.md). A random vault key encrypts
 * every saved login; on disk it is only kept locked twice: by the master
 * password and by the recovery code (either opens it). The vault key lives
 * in memory while the vault is unlocked and is wiped by lock().
 *
 * New logins can be saved while the vault is locked: they are sealed with the
 * vault's public key and moved under the vault key at the next unlock.
 */
import type { KeyObject } from 'node:crypto'
import type { Database } from '../storage/database'
import {
  MIN_MASTER_PASSWORD_LENGTH,
  type ChangePasswordResult,
  type PasswordEntry,
  type RecoveryCodeResult,
  type VaultAttempt,
  type VaultState
} from '@shared/passwords'
import {
  DEFAULT_KDF,
  decrypt,
  deriveKey,
  encrypt,
  newRecoveryCode,
  newSealKeys,
  normalizeRecoveryCode,
  openSealed,
  privateKeyFrom,
  randomKey,
  randomSalt,
  seal,
  type KdfParams
} from './vault-crypto'

const FORMAT = 1
const PASSWORD_AAD = 'teneke-vault-key:password'
const RECOVERY_AAD = 'teneke-vault-key:recovery'
const PRIVATE_AAD = 'teneke-vault-private-key'
const credentialAad = (origin: string): string => `teneke-credential:${origin}`

/** Wrong tries before waiting; then 5 s, doubling, at most 5 minutes. */
export const FREE_ATTEMPTS = 3
const FIRST_WAIT_MS = 5000
const MAX_WAIT_MS = 5 * 60 * 1000

/** A saved login with its password (only while unlocked, main process only). */
export interface Account {
  id: number
  username: string
  password: string
}

export interface ImportItem {
  origin: string
  username: string
  password: string
}

/** How a login compares to what is saved for its site. */
export type LoginComparison = 'new' | 'same' | 'changed' | 'unknown'

interface VaultRow {
  kdf: string
  password_salt: Uint8Array
  password_lock: Uint8Array
  recovery_salt: Uint8Array
  recovery_lock: Uint8Array
  public_key: Uint8Array
  private_lock: Uint8Array
}

interface CredentialRow {
  id: number
  origin: string
  secret: Uint8Array
  sealed: number
  updated_at: number
}

interface Secret {
  username: string
  password: string
}

export interface VaultOptions {
  /** scrypt cost (tests use a cheap one). */
  kdf?: KdfParams
  now?: () => number
}

const buf = (bytes: Uint8Array): Buffer => Buffer.from(bytes)

function secretBytes(secret: Secret): Buffer {
  return Buffer.from(JSON.stringify({ u: secret.username, p: secret.password }), 'utf8')
}

function secretFrom(bytes: Buffer | null): Secret | null {
  if (bytes === null) return null
  try {
    const parsed = JSON.parse(bytes.toString('utf8')) as { u?: unknown; p?: unknown }
    if (typeof parsed.u !== 'string' || typeof parsed.p !== 'string') return null
    return { username: parsed.u, password: parsed.p }
  } catch {
    return null
  }
}

function parseKdf(text: string): KdfParams | null {
  try {
    const value = JSON.parse(text) as Partial<KdfParams>
    const ok = [value.N, value.r, value.p].every(
      (n) => typeof n === 'number' && Number.isInteger(n) && n > 0
    )
    return ok ? (value as KdfParams) : null
  } catch {
    return null
  }
}

export class Vault {
  private key: Buffer | null = null
  private privateKey: KeyObject | null = null
  private failures = 0
  private blockedUntil = 0
  private readonly listeners = new Set<() => void>()
  private readonly kdf: KdfParams
  private readonly now: () => number

  constructor(
    private readonly db: Database,
    options: VaultOptions = {}
  ) {
    this.kdf = options.kdf ?? DEFAULT_KDF
    this.now = options.now ?? Date.now
  }

  state(): VaultState {
    if (this.row() === null) return 'none'
    return this.key === null ? 'locked' : 'unlocked'
  }

  /** Called after every change of state or of the saved logins. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Creates the vault (unlocked); the recovery code is shown once and never stored. */
  async setup(password: string): Promise<RecoveryCodeResult> {
    if (this.row() !== null) return { ok: false, retryInMs: 0, reason: 'exists' }
    if (!isStrongEnough(password)) return { ok: false, retryInMs: 0, reason: 'weak' }
    const key = randomKey()
    const code = newRecoveryCode()
    const passwordSalt = randomSalt()
    const recoverySalt = randomSalt()
    const passwordKey = await deriveKey(password, passwordSalt, this.kdf)
    const recoveryKey = await deriveKey(normalizeRecoveryCode(code) ?? '', recoverySalt, this.kdf)
    const sealKeys = newSealKeys()
    try {
      this.db
        .prepare(
          `INSERT INTO vault (id, format, kdf, password_salt, password_lock, recovery_salt,
             recovery_lock, public_key, private_lock, created_at)
           VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          FORMAT,
          JSON.stringify(this.kdf),
          passwordSalt,
          encrypt(passwordKey, key, PASSWORD_AAD),
          recoverySalt,
          encrypt(recoveryKey, key, RECOVERY_AAD),
          sealKeys.publicKey,
          encrypt(key, sealKeys.privateKey, PRIVATE_AAD),
          this.now()
        )
    } catch {
      // Another setup won the race.
      return { ok: false, retryInMs: 0, reason: 'exists' }
    }
    this.open(key)
    return { ok: true, recoveryCode: code }
  }

  /**
   * Opens the vault with the master password (also when it is open: the
   * saved logins list asks again). Wrong tries make the next ones wait.
   */
  async unlock(password: string): Promise<VaultAttempt> {
    const row = this.row()
    const wait = this.waitMs()
    if (row === null || wait > 0) return { ok: false, retryInMs: wait }
    const key = await this.keyFrom(row, password, 'password')
    if (key === null) return { ok: false, retryInMs: this.failed() }
    this.succeeded()
    this.open(key)
    return { ok: true }
  }

  /** Opens with the recovery code and sets a new master password; gives a new code. */
  async recover(typedCode: string, newPassword: string): Promise<RecoveryCodeResult> {
    const row = this.row()
    if (row === null) return { ok: false, retryInMs: 0, reason: 'wrong' }
    if (!isStrongEnough(newPassword)) return { ok: false, retryInMs: 0, reason: 'weak' }
    const wait = this.waitMs()
    if (wait > 0) return { ok: false, retryInMs: wait, reason: 'wrong' }
    const code = normalizeRecoveryCode(typedCode)
    const key = code === null ? null : await this.keyFrom(row, code, 'recovery')
    if (key === null) return { ok: false, retryInMs: this.failed(), reason: 'wrong' }
    this.succeeded()
    const nextCode = newRecoveryCode()
    await this.relock(key, newPassword, nextCode)
    this.open(key)
    return { ok: true, recoveryCode: nextCode }
  }

  /** New master password (the saved logins are not re-encrypted: only the lock changes). */
  async changePassword(current: string, next: string): Promise<ChangePasswordResult> {
    const row = this.row()
    if (row === null) return { ok: false, retryInMs: 0, reason: 'wrong' }
    if (!isStrongEnough(next)) return { ok: false, retryInMs: 0, reason: 'weak' }
    const wait = this.waitMs()
    if (wait > 0) return { ok: false, retryInMs: wait, reason: 'wrong' }
    const key = await this.keyFrom(row, current, 'password')
    if (key === null) return { ok: false, retryInMs: this.failed(), reason: 'wrong' }
    this.succeeded()
    await this.relock(key, next, null)
    this.open(key)
    return { ok: true }
  }

  /** Forgets the vault key (Teneke closing, Windows locked, "Kilitle"). */
  lock(): void {
    if (this.key === null) return
    this.key.fill(0)
    this.key = null
    this.privateKey = null
    this.changed()
  }

  /** Deletes the vault and every saved login (the user confirmed twice). */
  reset(): void {
    this.lock()
    this.db.exec('BEGIN')
    try {
      this.db.exec('DELETE FROM credentials; DELETE FROM password_never; DELETE FROM vault')
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    this.failures = 0
    this.blockedUntil = 0
    this.changed()
  }

  /** Whether logins are saved for this origin (works while locked). */
  hasSavedFor(origin: string): boolean {
    return (
      this.db.prepare('SELECT 1 AS found FROM credentials WHERE origin = ? LIMIT 1').get(origin) !==
      undefined
    )
  }

  /** Origins with saved logins (works while locked: the look-alike guard trusts them). */
  savedOrigins(): string[] {
    const rows = this.db.prepare('SELECT DISTINCT origin FROM credentials').all() as {
      origin: string
    }[]
    return rows.map((row) => row.origin)
  }

  /** The saved logins of an origin, newest first; empty while locked. */
  accountsFor(origin: string): Account[] {
    const key = this.key
    if (key === null) return []
    const rows = this.db
      .prepare(
        'SELECT id, origin, secret, sealed, updated_at FROM credentials WHERE origin = ? AND sealed = 0 ORDER BY updated_at DESC, id DESC'
      )
      .all(origin) as unknown as CredentialRow[]
    const accounts: Account[] = []
    for (const row of rows) {
      const secret = this.readSecret(key, row)
      if (secret) accounts.push({ id: row.id, ...secret })
    }
    return accounts
  }

  /** How a login compares to the saved ones ("unknown" while locked). */
  compare(origin: string, username: string, password: string): LoginComparison {
    if (this.key === null) return this.hasSavedFor(origin) ? 'unknown' : 'new'
    const same = this.accountsFor(origin).find((account) => account.username === username)
    if (!same) return 'new'
    return same.password === password ? 'same' : 'changed'
  }

  /** Saves a login (replacing the account's earlier password). False without a vault. */
  save(origin: string, username: string, password: string): boolean {
    const row = this.row()
    if (row === null) return false
    const key = this.key
    const now = this.now()
    if (key === null) {
      this.db
        .prepare(
          'INSERT INTO credentials (origin, secret, sealed, created_at, updated_at) VALUES (?, ?, 1, ?, ?)'
        )
        .run(
          origin,
          seal(buf(row.public_key), secretBytes({ username, password }), credentialAad(origin)),
          now,
          now
        )
    } else {
      this.store(key, origin, { username, password }, now)
    }
    this.changed()
    return true
  }

  /** Every saved login (no passwords); empty while locked. */
  list(): PasswordEntry[] {
    const key = this.key
    if (key === null) return []
    const rows = this.db
      .prepare(
        'SELECT id, origin, secret, sealed, updated_at FROM credentials WHERE sealed = 0 ORDER BY origin, id'
      )
      .all() as unknown as CredentialRow[]
    const entries: PasswordEntry[] = []
    for (const row of rows) {
      const secret = this.readSecret(key, row)
      if (secret) entries.push({ id: row.id, origin: row.origin, username: secret.username })
    }
    return entries.sort(
      (a, b) => a.origin.localeCompare(b.origin) || a.username.localeCompare(b.username)
    )
  }

  /** One saved password (shown on request); null while locked or unknown. */
  reveal(id: number): string | null {
    const key = this.key
    const row = this.credential(id)
    if (key === null || row === null) return null
    return this.readSecret(key, row)?.password ?? null
  }

  update(id: number, username: string, password: string): boolean {
    const key = this.key
    const row = this.credential(id)
    if (key === null || row === null) return false
    this.db
      .prepare('UPDATE credentials SET secret = ?, updated_at = ? WHERE id = ?')
      .run(
        encrypt(key, secretBytes({ username, password }), credentialAad(row.origin)),
        this.now(),
        id
      )
    this.changed()
    return true
  }

  remove(id: number): boolean {
    if (this.key === null) return false
    const result = this.db.prepare('DELETE FROM credentials WHERE id = ?').run(id)
    if (result.changes === 0) return false
    this.changed()
    return true
  }

  /** Adds many logins (an imported file); unlocked only. */
  importMany(items: readonly ImportItem[]): { added: number; updated: number; skipped: number } {
    const key = this.key
    const counts = { added: 0, updated: 0, skipped: 0 }
    if (key === null) return { ...counts, skipped: items.length }
    const now = this.now()
    this.db.exec('BEGIN')
    try {
      for (const item of items) {
        const result = this.store(key, item.origin, item, now)
        counts[result === 'added' ? 'added' : result === 'updated' ? 'updated' : 'skipped']++
      }
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    this.changed()
    return counts
  }

  /** Sites where the user said "never save" (plain, like Chrome's list). */
  neverSites(): string[] {
    const rows = this.db.prepare('SELECT origin FROM password_never ORDER BY origin').all() as {
      origin: string
    }[]
    return rows.map((row) => row.origin)
  }

  isNever(origin: string): boolean {
    return (
      this.db.prepare('SELECT 1 AS found FROM password_never WHERE origin = ?').get(origin) !==
      undefined
    )
  }

  setNever(origin: string, never: boolean): void {
    if (never) {
      this.db.prepare('INSERT OR IGNORE INTO password_never (origin) VALUES (?)').run(origin)
    } else {
      this.db.prepare('DELETE FROM password_never WHERE origin = ?').run(origin)
    }
    this.changed()
  }

  private row(): VaultRow | null {
    const row = this.db
      .prepare(
        'SELECT kdf, password_salt, password_lock, recovery_salt, recovery_lock, public_key, private_lock FROM vault WHERE id = 1'
      )
      .get() as VaultRow | undefined
    return row ?? null
  }

  private credential(id: number): CredentialRow | null {
    const row = this.db
      .prepare(
        'SELECT id, origin, secret, sealed, updated_at FROM credentials WHERE id = ? AND sealed = 0'
      )
      .get(id) as CredentialRow | undefined
    return row ?? null
  }

  private async keyFrom(
    row: VaultRow,
    secret: string,
    lock: 'password' | 'recovery'
  ): Promise<Buffer | null> {
    const kdf = parseKdf(row.kdf)
    if (kdf === null) {
      console.error('[passwords] The vault settings are damaged')
      return null
    }
    const salt = buf(lock === 'password' ? row.password_salt : row.recovery_salt)
    const locked = buf(lock === 'password' ? row.password_lock : row.recovery_lock)
    const derived = await deriveKey(secret, salt, kdf)
    const key = decrypt(derived, locked, lock === 'password' ? PASSWORD_AAD : RECOVERY_AAD)
    derived.fill(0)
    return key
  }

  /** Writes new locks for the vault key (new master password, and a new recovery code). */
  private async relock(key: Buffer, password: string, recoveryCode: string | null): Promise<void> {
    const passwordSalt = randomSalt()
    const passwordKey = await deriveKey(password, passwordSalt, this.kdf)
    if (recoveryCode === null) {
      this.db
        .prepare('UPDATE vault SET kdf = ?, password_salt = ?, password_lock = ? WHERE id = 1')
        .run(JSON.stringify(this.kdf), passwordSalt, encrypt(passwordKey, key, PASSWORD_AAD))
      return
    }
    const recoverySalt = randomSalt()
    const recoveryKey = await deriveKey(
      normalizeRecoveryCode(recoveryCode) ?? '',
      recoverySalt,
      this.kdf
    )
    // Both locks use the stored cost: written together.
    this.db
      .prepare(
        'UPDATE vault SET kdf = ?, password_salt = ?, password_lock = ?, recovery_salt = ?, recovery_lock = ? WHERE id = 1'
      )
      .run(
        JSON.stringify(this.kdf),
        passwordSalt,
        encrypt(passwordKey, key, PASSWORD_AAD),
        recoverySalt,
        encrypt(recoveryKey, key, RECOVERY_AAD)
      )
  }

  private open(key: Buffer): void {
    const row = this.row()
    if (this.key !== null && this.key !== key) this.key.fill(0)
    this.key = key
    const privateDer = row === null ? null : decrypt(key, buf(row.private_lock), PRIVATE_AAD)
    this.privateKey = privateDer === null ? null : privateKeyFrom(privateDer)
    privateDer?.fill(0)
    if (this.privateKey === null) console.error('[passwords] The vault private key is unreadable')
    this.absorbSealed(key)
    this.changed()
  }

  /** Logins saved while locked: moved under the vault key (newest wins per account). */
  private absorbSealed(key: Buffer): void {
    const privateKey = this.privateKey
    if (privateKey === null) return
    const rows = this.db
      .prepare(
        'SELECT id, origin, secret, sealed, updated_at FROM credentials WHERE sealed = 1 ORDER BY updated_at, id'
      )
      .all() as unknown as CredentialRow[]
    for (const row of rows) {
      const secret = secretFrom(openSealed(privateKey, buf(row.secret), credentialAad(row.origin)))
      this.db.prepare('DELETE FROM credentials WHERE id = ?').run(row.id)
      if (secret === null) {
        console.warn('[passwords] Dropped an unreadable login saved while locked')
        continue
      }
      this.store(key, row.origin, secret, row.updated_at)
    }
  }

  /** Adds a login or replaces the account's password (same origin and user name). */
  private store(
    key: Buffer,
    origin: string,
    secret: Secret,
    now: number
  ): 'added' | 'updated' | 'same' {
    const existing = this.accountsFor(origin).find((a) => a.username === secret.username)
    const blob = encrypt(key, secretBytes(secret), credentialAad(origin))
    if (existing) {
      if (existing.password === secret.password) return 'same'
      this.db
        .prepare('UPDATE credentials SET secret = ?, updated_at = ? WHERE id = ?')
        .run(blob, now, existing.id)
      return 'updated'
    }
    this.db
      .prepare(
        'INSERT INTO credentials (origin, secret, sealed, created_at, updated_at) VALUES (?, ?, 0, ?, ?)'
      )
      .run(origin, blob, now, now)
    return 'added'
  }

  private readSecret(key: Buffer, row: CredentialRow): Secret | null {
    const secret = secretFrom(decrypt(key, buf(row.secret), credentialAad(row.origin)))
    if (secret === null) console.warn(`[passwords] Login ${String(row.id)} is unreadable`)
    return secret
  }

  private waitMs(): number {
    return Math.max(0, this.blockedUntil - this.now())
  }

  /** A wrong try: how long until the next one may be made. */
  private failed(): number {
    this.failures++
    if (this.failures >= FREE_ATTEMPTS) {
      const wait = Math.min(FIRST_WAIT_MS * 2 ** (this.failures - FREE_ATTEMPTS), MAX_WAIT_MS)
      this.blockedUntil = this.now() + wait
    }
    return this.waitMs()
  }

  private succeeded(): void {
    this.failures = 0
    this.blockedUntil = 0
  }

  private changed(): void {
    for (const listener of this.listeners) {
      try {
        listener()
      } catch (error) {
        console.error('[passwords] Change listener failed:', error)
      }
    }
  }
}

/** At least MIN_MASTER_PASSWORD_LENGTH characters (letters as people count them). */
export function isStrongEnough(password: string): boolean {
  return [...new Intl.Segmenter().segment(password)].length >= MIN_MASTER_PASSWORD_LENGTH
}
