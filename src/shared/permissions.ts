/**
 * What is decided per site. The first four are asked about in the question
 * bar (owner decision 2026-11-14); everything else a website may request
 * (USB, Bluetooth, serial, HID, MIDI, screen sharing...) stays silently
 * denied. "popups" is never asked about: pop-ups without a click are blocked
 * and the user may allow them for a site (toolbar mark, site menu).
 *
 * Location is deliberately missing: measured on 2026-11-14, Electron 45 has
 * no working location source without a Google API key (a secret, plus nearby
 * Wi-Fi networks sent to Google), so asking would promise something that
 * cannot work. Add 'geolocation' here once a source exists.
 */
export const SITE_PERMISSION_KINDS = [
  'camera',
  'microphone',
  'notifications',
  'clipboard-read',
  'popups'
] as const

export type SitePermissionKind = (typeof SITE_PERMISSION_KINDS)[number]

/** What is remembered for a site. */
export type SitePermissionDecision = 'allow' | 'deny'

/** Names shown to the user (settings list, site menu). */
export const SITE_PERMISSION_NAMES: Readonly<Record<SitePermissionKind, string>> = {
  camera: 'Kamera',
  microphone: 'Mikrofon',
  notifications: 'Bildirimler',
  'clipboard-read': 'Pano okuma',
  popups: 'Açılır pencereler'
}

/** What the toolbar shows about the active tab's page (main -> UI). */
export interface SiteStatus {
  /** Camera / microphone the page was let use since it loaded. */
  mediaUse: SitePermissionKind[]
  /** Pop-ups the page tried to open without a click since it loaded. */
  blockedPopups: number
  /** Privacy dashboard (address bar shield); null when the tab shows no website. */
  shield: ShieldStatus | null
}

/** The address bar shield of the active tab's page. */
export interface ShieldStatus {
  /** Ads and trackers blocked on this page since it loaded. */
  blocked: number
  /** Whether ads and trackers are blocked on this site (off in general or for the site: false). */
  blocking: boolean
}

export const EMPTY_SITE_STATUS: SiteStatus = { mediaUse: [], blockedPopups: 0, shield: null }

/** One remembered answer, for the settings list. */
export interface SitePermissionEntry {
  /** The stored key (an origin); sent back only to forget this entry. */
  site: string
  /** The site as shown to the user (see siteLabel). */
  label: string
  kind: SitePermissionKind
  decision: SitePermissionDecision
}

/** Upper bound for a site key sent by the UI (an origin). */
export const MAX_SITE_KEY_LENGTH = 300

/**
 * The three buttons of the question bar: "Bu sefer izin ver" (forgotten when
 * the tab closes), "Her zaman izin ver" and "Reddet" (both remembered).
 */
export const PERMISSION_ANSWERS = ['allow-once', 'allow-always', 'deny'] as const
export type PermissionAnswer = (typeof PERMISSION_ANSWERS)[number]

/** The question the bar shows; built by the main process, never by a page. */
export interface PermissionPromptView {
  id: number
  /** Who asks, ready to show: "example.com" (see siteLabel). */
  site: string
  kinds: SitePermissionKind[]
}

/**
 * The bar's buttons work only this long after it appeared, so a click meant
 * for the page cannot land on a bar the page made pop up under the pointer.
 * The UI disables the buttons; the main process refuses earlier answers.
 */
export const PERMISSION_ARM_MS = 500

export function isSitePermissionKind(value: unknown): value is SitePermissionKind {
  return SITE_PERMISSION_KINDS.some((kind) => kind === value)
}
