import { existsSync, statSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type { Session } from 'electron'

/**
 * Saves downloads straight into the folder chosen in the settings (when one
 * is set; otherwise Chromium asks with its own save dialog, as before).
 * The file name comes from the website, so it is cleaned first: no folders,
 * no characters Windows forbids, no reserved device names, and an existing
 * file is never overwritten ("x (1).pdf").
 */

const FORBIDDEN = /[<>:"/\\|?*\p{Cc}]/gu
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\..*)?$/i
const MAX_NAME_LENGTH = 200

export function safeFileName(raw: string): string {
  let name = basename(raw.replace(/\\/g, '/')).replace(FORBIDDEN, '_')
  // Windows drops trailing dots and spaces; leading dots make hidden files.
  name = name.replace(/^[.\s]+/, '').replace(/[.\s]+$/, '')
  if (RESERVED.test(name)) name = `_${name}`
  if (name.length > MAX_NAME_LENGTH) {
    const extension = extname(name).slice(0, 20)
    name = name.slice(0, MAX_NAME_LENGTH - extension.length) + extension
  }
  return name === '' ? 'indirme' : name
}

/** `name` inside `dir`, numbered "name (1).ext", "name (2).ext"... if taken. */
export function uniquePath(dir: string, name: string, exists: (path: string) => boolean): string {
  const extension = extname(name)
  const stem = name.slice(0, name.length - extension.length)
  let candidate = join(dir, name)
  for (let n = 1; exists(candidate) && n < 10_000; n++) {
    candidate = join(dir, `${stem} (${String(n)})${extension}`)
  }
  return candidate
}

function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

export function installDownloadLocation(
  ses: Session,
  downloadDirectory: () => string | null
): void {
  ses.on('will-download', (_event, item) => {
    const dir = downloadDirectory()
    if (dir === null) return // Chromium's save dialog asks the user
    if (!isFolder(dir)) {
      console.warn('[downloads] Download folder is missing; asking instead:', dir)
      return
    }
    item.setSavePath(uniquePath(dir, safeFileName(item.getFilename()), existsSync))
  })
}
