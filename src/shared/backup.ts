/**
 * The moving / backup file: what the settings panel gets back. Types only
 * (the sandboxed preload bundles it).
 */

/** Shortest password for a backup file (the same rule as the master password). */
export const MIN_BACKUP_PASSWORD_LENGTH = 12
export const MAX_BACKUP_PASSWORD_LENGTH = 256

export type BackupCreateResult =
  | {
      ok: true
      /** The file's name (where it was saved is the user's own choice). */
      fileName: string
      bookmarks: number
      readingList: number
      /** null: passwords were not included. */
      passwords: number | null
    }
  | {
      ok: false
      reason: 'cancelled' | 'weak' | 'no-vault' | 'wrong-master' | 'failed'
      retryInMs: number
    }

export type BackupRestoreResult =
  | {
      ok: true
      bookmarks: number
      readingList: number
      settings: number
      /** Passwords added or updated; null when the file had none. */
      passwords: number | null
      /** The file had passwords but the vault was not open (or not created). */
      passwordsSkipped: number
    }
  | { ok: false; reason: 'cancelled' | 'invalid' | 'wrong' | 'failed' }
