/**
 * Fire button, login suggestion (owner decision 2026-11-16): after the user
 * fills in a password on a page and that page moves on, Teneke offers to
 * protect the site from the fire button. Pure rules, unit tested; the page
 * check itself is in LoginWatcher.
 *
 * What is read from the page: only whether a password field has something
 * in it (true / false). The password itself is never read.
 */
import { siteKey } from '../blocker/AdBlocker'
import { isProtected } from './fire-policy'

/** A filled password counts this long; the page must move on within it. */
export const LOGIN_WINDOW_MS = 2 * 60 * 1000

/**
 * Second-level names under which sites register ("example.com.tr"). Without
 * a full public suffix list, these cover the common cases; any other name
 * keeps its last two labels.
 */
const SECOND_LEVEL = new Set([
  'com.tr',
  'net.tr',
  'org.tr',
  'edu.tr',
  'gov.tr',
  'k12.tr',
  'bel.tr',
  'av.tr',
  'co.uk',
  'org.uk',
  'ac.uk',
  'gov.uk',
  'com.au',
  'net.au',
  'org.au',
  'co.jp',
  'ne.jp',
  'co.nz',
  'co.za',
  'com.br',
  'com.cn',
  'com.mx',
  'co.in',
  'co.kr',
  'com.ar',
  'com.sg',
  'com.hk'
])

/**
 * The name a login belongs to: "accounts.google.com" -> "google.com",
 * "giris.edevlet.gov.tr" -> "edevlet.gov.tr". null for addresses without a
 * dotted host name (IP addresses, "localhost").
 */
export function loginSite(hostname: string): string | null {
  const host = siteKey(hostname)
  if (host === '' || !host.includes('.') || /^[\d.]+$/.test(host) || host.includes(':')) {
    return null
  }
  const labels = host.split('.')
  const lastTwo = labels.slice(-2).join('.')
  const keep = SECOND_LEVEL.has(lastTwo) ? 3 : 2
  return labels.length <= keep ? host : labels.slice(-keep).join('.')
}

/** Whether the suggestion may be shown for `site`. */
export function shouldSuggest(
  site: string,
  fireproof: readonly string[],
  declined: readonly string[]
): boolean {
  return !isProtected(site, fireproof) && !declined.includes(site)
}

/**
 * Key presses and clicks (or taps) after which a page may be sending a login.
 * A page's key press arrives as "rawKeyDown" (measured 2026-11-16).
 */
export function startsLoginCheck(type: string, key: string | undefined): boolean {
  if (type === 'mouseDown' || type === 'gestureTap' || type === 'touchEnd') return true
  return (type === 'rawKeyDown' || type === 'keyDown') && key === 'Enter'
}

/**
 * Runs in the page's isolated world (never its own JavaScript world): true
 * when a password field of the page has something in it. Constant code.
 */
export const FILLED_PASSWORD_CHECK = `(() => {
  for (const field of document.querySelectorAll('input[type="password"]')) {
    if (field.value !== '') return true
  }
  return false
})()`
