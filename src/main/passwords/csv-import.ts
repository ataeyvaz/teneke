/**
 * Reads the passwords file of Google Password Manager / Chrome ("Export
 * passwords": name,url,username,password,note). The file is plain text with
 * every password readable, so the user is told to delete it afterwards.
 */
import { MAX_SITE_PASSWORD_LENGTH, MAX_USERNAME_LENGTH } from '@shared/passwords'
import { loginOrigin } from './login-origin'
import type { ImportItem } from './Vault'

/** Larger files are not password exports. */
export const MAX_IMPORT_BYTES = 10 * 1024 * 1024
export const MAX_IMPORT_ROWS = 20_000

/** RFC 4180 rows: quoted fields may hold commas, quotes ("") and line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const input = text.startsWith('﻿') ? text.slice(1) : text
  for (let i = 0; i < input.length; i++) {
    const char = input.charAt(i)
    if (quoted) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"'
          i++
        } else {
          quoted = false
        }
      } else {
        field += char
      }
    } else if (char === '"') {
      quoted = true
    } else if (char === ',') {
      row.push(field)
      field = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else {
      field += char
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((r) => !(r.length === 1 && r[0] === ''))
}

export interface ParsedImport {
  items: ImportItem[]
  /** Rows without a usable address (not https), user name or password. */
  skipped: number
}

/** null when the file is not a password export (no url/username/password columns). */
export function importItems(text: string): ParsedImport | null {
  const rows = parseCsv(text)
  const header = rows[0]?.map((name) => name.trim().toLowerCase())
  if (!header) return null
  const urlAt = header.indexOf('url')
  const userAt = header.indexOf('username')
  const passwordAt = header.indexOf('password')
  if (urlAt < 0 || userAt < 0 || passwordAt < 0) return null
  const items: ImportItem[] = []
  let skipped = 0
  for (const row of rows.slice(1, MAX_IMPORT_ROWS + 1)) {
    const origin = loginOrigin(row[urlAt] ?? '')
    const username = row[userAt] ?? ''
    const password = row[passwordAt] ?? ''
    if (
      origin === null ||
      password === '' ||
      password.length > MAX_SITE_PASSWORD_LENGTH ||
      username.length > MAX_USERNAME_LENGTH
    ) {
      skipped++
      continue
    }
    items.push({ origin, username, password })
  }
  skipped += Math.max(0, rows.length - 1 - MAX_IMPORT_ROWS)
  return { items, skipped }
}
