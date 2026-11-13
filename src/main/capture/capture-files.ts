/**
 * Where screenshots and recordings go, and what they are called. Pure, unit
 * tested. The UI never names a file or a folder: the main process does.
 */

const pad = (value: number): string => String(value).padStart(2, '0')

/** "Teneke 2026-11-13 14.32.05.png" (local time; no characters Windows forbids). */
export function captureFileName(now: Date, extension: 'png' | 'webm'): string {
  const date = `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  const time = `${pad(now.getHours())}.${pad(now.getMinutes())}.${pad(now.getSeconds())}`
  return `Teneke ${date} ${time}.${extension}`
}

/** Sub-folder of the user's Pictures / Videos folder (owner decision 2026-11-13). */
export const CAPTURE_FOLDER_NAME = 'Teneke'

/**
 * Upper bound for a full-page screenshot's height in image pixels. Longer
 * pages are cut off (Chrome has a similar limit); the image would otherwise
 * need hundreds of MB of memory.
 */
export const MAX_FULL_PAGE_HEIGHT_PX = 16_384
