/**
 * Making and restoring the moving / backup file (backup-format.ts). Restoring
 * adds what is missing — it never deletes: bookmarks and reading list pages
 * that are already here stay, settings take the file's values (each checked
 * like a change from the settings panel), passwords go into the vault when it
 * is open.
 */
import type { BackupCreateResult, BackupRestoreResult } from '@shared/backup'
import { MIN_BACKUP_PASSWORD_LENGTH } from '@shared/backup'
import type { BookmarkEntry } from '@shared/bookmarks'
import type { BookmarkImport } from '../bookmarks/BookmarkStore'
import type { ReadingEntry } from '@shared/reading-list'
import type { SettingKey, Settings } from '@shared/settings'
import type { PasswordEntry, VaultAttempt, VaultState } from '@shared/passwords'
import type { ImportItem } from '../passwords/Vault'
import type { KdfParams } from '../passwords/vault-crypto'
import { MAX_BACKUP_BYTES, openBackup, sealBackup, type BackupContent } from './backup-format'

/** Settings that belong to this computer only (a folder path), never moved. */
const LOCAL_SETTINGS: readonly SettingKey[] = ['downloadDirectory']

export interface BackupSources {
  bookmarks: {
    list(): BookmarkEntry[]
    importMany(items: readonly BookmarkImport[]): { added: number; skipped: number }
  }
  readingList: {
    list(): ReadingEntry[]
    has(url: string): boolean
    add(url: string, title: string): boolean
  }
  settings: { get(): Settings; set(key: SettingKey, value: unknown): boolean }
  vault: {
    state(): VaultState
    unlock(password: string): Promise<VaultAttempt>
    list(): PasswordEntry[]
    reveal(id: number): string | null
    importMany(items: readonly ImportItem[]): { added: number; updated: number; skipped: number }
  }
  /** OS dialogs (null: cancelled) and the file itself. */
  chooseSavePath(parent: unknown): Promise<string | null>
  chooseOpenPath(parent: unknown): Promise<string | null>
  writeFile(path: string, text: string): Promise<void>
  /** Reads a file of at most `maxBytes`; throws when it is larger or unreadable. */
  readFile(path: string, maxBytes: number): Promise<string>
  /** scrypt cost (tests use a cheap one). */
  kdf?: KdfParams
  now?: () => number
}

function fileNameOf(path: string): string {
  return path.split(/[\\/]/).pop() ?? path
}

export class BackupService {
  constructor(private readonly sources: BackupSources) {}

  /** Collects everything, locks it with `password`, saves where the user chooses. */
  async create(
    password: string,
    masterPassword: string | null,
    parent: unknown
  ): Promise<BackupCreateResult> {
    if ([...new Intl.Segmenter().segment(password)].length < MIN_BACKUP_PASSWORD_LENGTH) {
      return { ok: false, reason: 'weak', retryInMs: 0 }
    }
    const { vault } = this.sources
    let passwords: BackupContent['passwords'] = null
    if (masterPassword !== null) {
      if (vault.state() === 'none') return { ok: false, reason: 'no-vault', retryInMs: 0 }
      const attempt = await vault.unlock(masterPassword)
      if (!attempt.ok) return { ok: false, reason: 'wrong-master', retryInMs: attempt.retryInMs }
      passwords = []
      for (const entry of vault.list()) {
        const secret = vault.reveal(entry.id)
        if (secret !== null) {
          passwords.push({ origin: entry.origin, username: entry.username, password: secret })
        }
      }
    }
    const all = this.sources.settings.get()
    const settings: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(all)) {
      if (!LOCAL_SETTINGS.includes(key as SettingKey)) settings[key] = value
    }
    const content: BackupContent = {
      createdAt: (this.sources.now ?? Date.now)(),
      bookmarks: this.sources.bookmarks
        .list()
        .map(({ url, title, folder }) => ({ url, title, folder })),
      readingList: this.sources.readingList
        .list()
        .map(({ url, title, read }) => ({ url, title, read })),
      settings,
      passwords
    }
    const text = await sealBackup(content, password, this.sources.kdf)
    const path = await this.sources.chooseSavePath(parent)
    if (path === null) return { ok: false, reason: 'cancelled', retryInMs: 0 }
    try {
      await this.sources.writeFile(path, text)
    } catch (error) {
      console.warn('[backup] The file could not be written:', error)
      return { ok: false, reason: 'failed', retryInMs: 0 }
    }
    return {
      ok: true,
      fileName: fileNameOf(path),
      bookmarks: content.bookmarks.length,
      readingList: content.readingList.length,
      passwords: passwords === null ? null : passwords.length
    }
  }

  /** Opens a file the user chooses and adds what it holds. */
  async restore(password: string, parent: unknown): Promise<BackupRestoreResult> {
    const path = await this.sources.chooseOpenPath(parent)
    if (path === null) return { ok: false, reason: 'cancelled' }
    let text: string
    try {
      text = await this.sources.readFile(path, MAX_BACKUP_BYTES)
    } catch (error) {
      console.warn('[backup] The file could not be read:', error)
      return { ok: false, reason: 'invalid' }
    }
    const opened = await openBackup(text, password)
    if (!opened.ok) return opened
    const { content } = opened

    const { added: bookmarks } = this.sources.bookmarks.importMany(
      content.bookmarks.map((entry) => ({ ...entry, folder: entry.folder ?? [] }))
    )

    let readingList = 0
    // Oldest first, so the newest ends up on top as it was.
    for (const entry of [...content.readingList].reverse()) {
      if (this.sources.readingList.has(entry.url)) continue
      if (this.sources.readingList.add(entry.url, entry.title)) readingList++
    }

    let settings = 0
    const current = this.sources.settings.get()
    for (const [key, value] of Object.entries(content.settings)) {
      if (!(key in current) || LOCAL_SETTINGS.includes(key as SettingKey)) continue
      if (this.sources.settings.set(key as SettingKey, value)) settings++
    }

    let passwords: number | null = null
    let passwordsSkipped = 0
    if (content.passwords !== null) {
      if (this.sources.vault.state() === 'unlocked') {
        const counts = this.sources.vault.importMany(content.passwords)
        passwords = counts.added + counts.updated
      } else {
        passwords = 0
        passwordsSkipped = content.passwords.length
      }
    }
    return { ok: true, bookmarks, readingList, settings, passwords, passwordsSkipped }
  }
}
