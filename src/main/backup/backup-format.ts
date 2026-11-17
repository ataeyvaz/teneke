/**
 * The moving / backup file (owner request 2026-11-17): bookmarks, reading
 * list, settings and — if asked — saved passwords in one file, locked with a
 * password the user chooses (scrypt + AES-256-GCM, the vault's own building
 * blocks). Without that password the file cannot be read.
 *
 * Layout: a small JSON envelope { format, version, kdf, salt, data } where
 * `data` is the encrypted, gzip-compressed JSON of BackupContent.
 */
import { gunzipSync, gzipSync } from 'node:zlib'
import { z } from 'zod'
import { MAX_SITE_PASSWORD_LENGTH, MAX_USERNAME_LENGTH } from '@shared/passwords'
import {
  DEFAULT_KDF,
  decrypt,
  deriveKey,
  encrypt,
  randomSalt,
  type KdfParams
} from '../passwords/vault-crypto'
import { loginOrigin } from '../passwords/login-origin'

export const BACKUP_FORMAT = 'teneke-backup'
export const BACKUP_VERSION = 1
const AAD = 'teneke-backup-v1'
/** Larger files are not Teneke backups. */
export const MAX_BACKUP_BYTES = 50 * 1024 * 1024
/** Uncompressed content at most (guards against a "zip bomb"). */
const MAX_CONTENT_BYTES = 200 * 1024 * 1024

const webUrl = z
  .string()
  .max(4096)
  .refine((value) => /^https?:\/\//i.test(value), 'Must be a web address')
const title = z.string().max(1000)

export const backupContentSchema = z.object({
  createdAt: z.number().int().min(0),
  bookmarks: z
    .array(z.object({ url: webUrl, title, folder: z.array(title).max(64).optional() }))
    .max(100_000),
  readingList: z.array(z.object({ url: webUrl, title, read: z.boolean() })).max(100_000),
  /** Raw values; each is checked with its own setting schema when restored. */
  settings: z.record(z.string().max(100), z.unknown()),
  /** null: passwords were not included. */
  passwords: z
    .array(
      z.object({
        origin: z
          .string()
          .max(300)
          .refine((origin) => loginOrigin(origin) === origin, 'Must be a login origin'),
        username: z.string().max(MAX_USERNAME_LENGTH),
        password: z.string().min(1).max(MAX_SITE_PASSWORD_LENGTH)
      })
    )
    .max(100_000)
    .nullable()
})

export type BackupContent = z.infer<typeof backupContentSchema>

const envelopeSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.literal(BACKUP_VERSION),
  kdf: z.object({
    N: z
      .number()
      .int()
      .min(1024)
      .max(2 ** 18),
    // Bounded so a crafted file cannot ask for gigabytes of memory (at most 256 MiB).
    r: z.number().int().min(1).max(8),
    p: z.number().int().min(1).max(2)
  }),
  salt: z.string().max(100),
  data: z.string()
})

/** The file's text for `content`, locked with `password`. */
export async function sealBackup(
  content: BackupContent,
  password: string,
  kdf: KdfParams = DEFAULT_KDF
): Promise<string> {
  const salt = randomSalt()
  const key = await deriveKey(password, salt, kdf)
  const data = encrypt(key, gzipSync(Buffer.from(JSON.stringify(content), 'utf8')), AAD)
  key.fill(0)
  return JSON.stringify({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    kdf,
    salt: salt.toString('base64'),
    data: data.toString('base64')
  })
}

export type OpenedBackup =
  { ok: true; content: BackupContent } | { ok: false; reason: 'invalid' | 'wrong' }

/** Reads a backup file: 'invalid' when it is not one, 'wrong' for a wrong password. */
export async function openBackup(text: string, password: string): Promise<OpenedBackup> {
  let envelope: z.infer<typeof envelopeSchema>
  try {
    const parsed = envelopeSchema.safeParse(JSON.parse(text))
    if (!parsed.success) return { ok: false, reason: 'invalid' }
    envelope = parsed.data
  } catch {
    return { ok: false, reason: 'invalid' }
  }
  const key = await deriveKey(password, Buffer.from(envelope.salt, 'base64'), envelope.kdf)
  const packed = decrypt(key, Buffer.from(envelope.data, 'base64'), AAD)
  key.fill(0)
  if (packed === null) return { ok: false, reason: 'wrong' }
  try {
    const json = gunzipSync(packed, { maxOutputLength: MAX_CONTENT_BYTES }).toString('utf8')
    const content = backupContentSchema.safeParse(JSON.parse(json))
    return content.success ? { ok: true, content: content.data } : { ok: false, reason: 'invalid' }
  } catch {
    return { ok: false, reason: 'invalid' }
  }
}
