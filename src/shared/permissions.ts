/**
 * Site permissions the user can be asked about (owner decision 2026-11-14).
 * Everything else a website may request (USB, Bluetooth, serial, HID, MIDI,
 * screen sharing...) stays silently denied.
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
  'clipboard-read'
] as const

export type SitePermissionKind = (typeof SITE_PERMISSION_KINDS)[number]

/** What is remembered for a site. */
export type SitePermissionDecision = 'allow' | 'deny'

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
