import { statSync } from 'node:fs'
import { basename, extname, join } from 'node:path'

/**
 * Download file names come from the website, so they are cleaned first: no
 * folders, no characters Windows forbids, no reserved device names, and an
 * existing file is never overwritten ("x (1).pdf"). Used by DownloadManager.
 */

const FORBIDDEN = /[<>:"/\\|?*\p{Cc}]/gu
// Invisible format characters: a right-to-left override makes "fdp.exe" look
// like "exe.pdf"; zero-width ones can hide inside the extension.
const INVISIBLE = /\p{Cf}/gu
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\..*)?$/i
const MAX_NAME_LENGTH = 200

export function safeFileName(raw: string): string {
  let name = basename(raw.replace(/\\/g, '/'))
    .replace(INVISIBLE, '')
    .replace(FORBIDDEN, '_')
    // Long runs of spaces could push ".exe" out of sight in the question.
    .replace(/\s+/gu, ' ')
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

export function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}
