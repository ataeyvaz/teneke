/**
 * Reading bookmarks from another browser (owner request 2026-11-17: move
 * from Chrome, keep following it). Two sources:
 *
 * - Chrome's own bookmarks file (JSON, in its profile folder). It is what
 *   Chrome keeps in step with the Google account, so following it brings the
 *   account's bookmarks too. Teneke only reads it; Chrome may be running.
 * - A bookmarks HTML file ("Netscape" format), as exported by Chrome, Edge,
 *   Firefox and others.
 *
 * Pure functions on text; the files themselves are untrusted input.
 */
import { join } from 'node:path'
import type { BookmarkImport } from './BookmarkStore'

/** Where Chrome's "Other bookmarks" and "Mobile bookmarks" go. */
export const OTHER_FOLDER = 'Diğer yer imleri'
export const MOBILE_FOLDER = 'Mobil yer imleri'

/** Larger bookmark files are refused (Chrome's is ~1 MB for ~1000 bookmarks). */
export const MAX_BOOKMARK_FILE_BYTES = 32 * 1024 * 1024
/** Most bookmarks read from one file. */
const MAX_ITEMS = 50_000
/** Deeper nesting is not followed. */
const MAX_NESTING = 64

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Chrome's bookmarks file -> bookmarks in Chrome's order: the bookmark bar
 * (top level here too), then "Other" and "Mobile" as folders. Keys are
 * Chrome's guids. null: not a Chrome bookmarks file.
 */
export function chromeBookmarksFrom(text: string): BookmarkImport[] | null {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  if (!isRecord(data) || !isRecord(data.roots)) return null
  const out: BookmarkImport[] = []
  const walk = (node: unknown, folder: string[], depth: number): void => {
    if (!isRecord(node) || depth > MAX_NESTING || out.length >= MAX_ITEMS) return
    if (node.type === 'url') {
      if (typeof node.url !== 'string') return
      const key = typeof node.guid === 'string' && node.guid !== '' ? node.guid : `url:${node.url}`
      out.push({
        url: node.url,
        title: typeof node.name === 'string' ? node.name : '',
        folder,
        key
      })
      return
    }
    if (node.type !== 'folder' || !Array.isArray(node.children)) return
    for (const child of node.children) {
      const name = isRecord(child) && typeof child.name === 'string' ? child.name : ''
      walk(
        child,
        isRecord(child) && child.type === 'folder' ? [...folder, name] : folder,
        depth + 1
      )
    }
  }
  walk(data.roots.bookmark_bar, [], 0)
  walk(data.roots.other, [OTHER_FOLDER], 0)
  walk(data.roots.synced, [MOBILE_FOLDER], 0)
  return out
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' '
}

/** Text of an HTML fragment: tags dropped, character references decoded. */
function textOf(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, ref: string) => {
      if (ref.startsWith('#')) {
        const code =
          ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10)
        return Number.isInteger(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : ''
      }
      return ENTITIES[ref.toLowerCase()] ?? whole
    })
}

/** One attribute's value from a tag's attribute text. */
function attribute(attributes: string, name: string): string | null {
  const match = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(
    attributes
  )
  if (!match) return null
  return textOf(match[2] ?? match[3] ?? match[4] ?? '')
}

/**
 * A bookmarks HTML file -> bookmarks in file order. The bookmark bar folder
 * (PERSONAL_TOOLBAR_FOLDER) becomes the top level; everything else goes
 * under "Diğer yer imleri". null: not a bookmarks file.
 */
export function htmlBookmarksFrom(text: string): BookmarkImport[] | null {
  if (!/<!DOCTYPE\s+NETSCAPE-Bookmark-file/i.test(text) && !/<DL>/i.test(text)) return null
  const out: BookmarkImport[] = []
  // One entry per open <DL>: the folder it lists ('toolbar' for the bar; null for the outermost list).
  const stack: (string | null | { toolbar: true })[] = []
  let pending: string | { toolbar: true } | null = null
  const token =
    /<DL\b[^>]*>|<\/DL\s*>|<H3\b([^>]*)>([\s\S]*?)<\/H3\s*>|<A\b([^>]*)>([\s\S]*?)<\/A\s*>/gi
  for (let match = token.exec(text); match !== null; match = token.exec(text)) {
    const tag = match[0].slice(0, 3).toUpperCase()
    if (tag === '<DL') {
      if (stack.length < MAX_NESTING) stack.push(pending)
      pending = null
    } else if (tag === '</D') {
      stack.pop()
    } else if (tag === '<H3') {
      pending = /PERSONAL_TOOLBAR_FOLDER\s*=\s*"?true/i.test(match[1] ?? '')
        ? { toolbar: true }
        : textOf(match[2] ?? '').trim()
    } else {
      const url = attribute(match[3] ?? '', 'HREF')
      if (url === null || out.length >= MAX_ITEMS) continue
      const toolbarAt = stack.findIndex((entry) => typeof entry === 'object' && entry !== null)
      const names = (from: number): string[] =>
        stack.slice(from).filter((entry): entry is string => typeof entry === 'string')
      const folder = toolbarAt === -1 ? [OTHER_FOLDER, ...names(0)] : names(toolbarAt + 1)
      out.push({ url: url.trim(), title: textOf(match[4] ?? '').trim(), folder })
    }
  }
  return out
}

/** Chrome profile folder names Teneke reads. */
const PROFILE_NAME = /^(Default|Profile \d{1,4})$/

/**
 * The bookmarks file of the Chrome profile used last (Chrome's "Local State"),
 * or of the default profile.
 */
export function chromeBookmarksPath(localAppData: string, localState: string | null): string {
  const userData = join(localAppData, 'Google', 'Chrome', 'User Data')
  let profile = 'Default'
  if (localState !== null) {
    try {
      const state: unknown = JSON.parse(localState)
      const lastUsed =
        isRecord(state) && isRecord(state.profile) ? state.profile.last_used : undefined
      if (typeof lastUsed === 'string' && PROFILE_NAME.test(lastUsed)) profile = lastUsed
    } catch {
      // Unreadable state: the default profile.
    }
  }
  return join(userData, profile, 'Bookmarks')
}

/** Chrome's "Local State" file (names the profile used last). */
export function chromeLocalStatePath(localAppData: string): string {
  return join(localAppData, 'Google', 'Chrome', 'User Data', 'Local State')
}
