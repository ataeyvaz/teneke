/**
 * Permission decisions. Pure, no Electron imports.
 *
 * Default: DENY (CLAUDE.md section 5). The only exceptions are permissions
 * that Chrome also grants without asking, that need a user gesture and that
 * the user can always leave with Esc / that are write-only. Approved by the
 * project owner on 2026-11-12 (see SUREC.md "Karar Günlüğü").
 * Camera, microphone, notifications and clipboard reading are asked per site
 * (owner decision 2026-11-14; SitePermissions). Everything else: denied.
 */
import type { SitePermissionKind } from '@shared/permissions'

export interface PermissionQuery {
  permission: string
  requestingOrigin: string
}

/** Granted to websites without a prompt. Never extend without owner approval. */
export const AUTO_GRANTED_PERMISSIONS: ReadonlySet<string> = new Set([
  'fullscreen', // video players; user gesture required, Esc exits
  'clipboard-sanitized-write', // "Copy" buttons; write-only, reading stays denied
  'pointerLock' // games; user gesture required, Esc exits
])

function isWebOrigin(origin: string): boolean {
  try {
    const { protocol } = new URL(origin)
    return protocol === 'https:' || protocol === 'http:'
  } catch {
    return false
  }
}

export function decidePermission({ permission, requestingOrigin }: PermissionQuery): boolean {
  return AUTO_GRANTED_PERMISSIONS.has(permission) && isWebOrigin(requestingOrigin)
}

/**
 * The key site decisions are stored under: the page's origin
 * ("https://example.com"), or '' for anything that is not a website.
 */
export function siteOf(url: string): string {
  try {
    const { protocol, origin } = new URL(url)
    return protocol === 'https:' || protocol === 'http:' ? origin : ''
  } catch {
    return ''
  }
}

const MEDIA_KINDS: Readonly<Record<string, SitePermissionKind | undefined>> = {
  video: 'camera',
  audio: 'microphone'
}

/**
 * What a permission *request* asks the user for (see SitePermissions), or
 * null when the permission is not one we ask about — the caller then falls
 * back to decidePermission(). Chromium's "media" names what it wants in
 * `mediaTypes`; an empty or unknown list is refused instead of guessed.
 */
export function requestedKinds(
  permission: string,
  mediaTypes: readonly string[] | undefined
): SitePermissionKind[] | null {
  if (permission === 'notifications') return ['notifications']
  if (permission === 'clipboard-read') return ['clipboard-read']
  if (permission !== 'media' || !mediaTypes || mediaTypes.length === 0) return null
  const kinds = new Set<SitePermissionKind>()
  for (const type of mediaTypes) {
    const kind = MEDIA_KINDS[type]
    if (!kind) return null
    kinds.add(kind)
  }
  return [...kinds]
}

/**
 * What a synchronous permission *check* is about. A "media" check without a
 * clear type must hold for both camera and microphone.
 */
export function checkedKinds(
  permission: string,
  mediaType: string | undefined
): SitePermissionKind[] | null {
  if (permission !== 'media') return requestedKinds(permission, undefined)
  const kind = mediaType === undefined ? undefined : MEDIA_KINDS[mediaType]
  return kind ? [kind] : ['camera', 'microphone']
}
