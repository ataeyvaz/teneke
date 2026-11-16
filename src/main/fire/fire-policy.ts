/**
 * Fire button decisions, pure and unit tested: where a time range starts,
 * which sites lose their data, which cookies go.
 */
import { isCoveredBy, siteKey } from '../blocker/AdBlocker'
import type { FireRange } from '@shared/fire'

const HOUR_MS = 60 * 60 * 1000

/** Start of the range (ms since epoch); "today" starts at local midnight. */
export function fireRangeStart(range: FireRange, now: Date): number {
  if (range === 'all') return 0
  if (range === 'hour') return now.getTime() - HOUR_MS
  const midnight = new Date(now)
  midnight.setHours(0, 0, 0, 0)
  return midnight.getTime()
}

/**
 * Two names are related when one is the other or a subdomain of it. A
 * protected "mail.google.com" keeps the cookies of "google.com" (its login
 * lives there) and of "x.mail.google.com".
 */
function related(a: string, b: string): boolean {
  return isCoveredBy(a, [b]) || isCoveredBy(b, [a])
}

export function isProtected(hostname: string, fireproof: readonly string[]): boolean {
  const host = siteKey(hostname)
  return fireproof.some((site) => related(host, site))
}

/**
 * The protected sites after protecting (`on`) or unprotecting the site of
 * `hostname`: on adds "example.com" ("www." dropped); off removes every
 * entry related to the host (so the menu item never says "protected" after
 * it was turned off).
 */
export function withFireproof(
  fireproof: readonly string[],
  hostname: string,
  on: boolean
): string[] {
  const host = siteKey(hostname)
  const others = fireproof.filter((site) => !related(host, site))
  if (!on) return others
  // Already covered by a parent entry ("google.com" covers "mail.google.com").
  if (fireproof.some((site) => isCoveredBy(host, [site]))) return [...fireproof]
  return [...others, host]
}

/**
 * Host names (as visited) whose data goes: every visited host that is not
 * protected, without duplicates.
 */
export function burnHosts(visited: readonly string[], fireproof: readonly string[]): string[] {
  const hosts = new Set<string>()
  for (const raw of visited) {
    const host = raw.toLowerCase()
    if (host === '' || isProtected(host, fireproof)) continue
    hosts.add(host)
  }
  return [...hosts]
}

/** Number of distinct sites ("www." folded) among the hosts, for the dialog. */
export function siteCount(hosts: readonly string[]): number {
  return new Set(hosts.map(siteKey)).size
}

/**
 * Whether a cookie goes. `targets` are the hosts that burn ('all': every
 * site). A cookie of a protected site (or of a parent domain a protected
 * site uses) always stays; a cookie whose domain a burnt host uses goes.
 */
export function cookieBurns(
  cookieDomain: string,
  targets: readonly string[] | 'all',
  fireproof: readonly string[]
): boolean {
  const domain = cookieDomain.replace(/^\./, '').toLowerCase()
  if (domain === '') return false
  if (isProtected(domain, fireproof)) return false
  if (targets === 'all') return true
  return targets.some((host) => related(siteKey(host), siteKey(domain)))
}

/** The address a cookie is removed with (cookies.remove takes a URL). */
export function cookieUrl(cookie: { domain?: string; path?: string; secure?: boolean }): string {
  const host = (cookie.domain ?? '').replace(/^\./, '')
  const path = cookie.path !== undefined && cookie.path.startsWith('/') ? cookie.path : '/'
  return `${cookie.secure === true ? 'https' : 'http'}://${host}${path}`
}

/** Origins of hosts (both schemes; "www." and bare both, as sites use either). */
export function originsOf(hosts: readonly string[]): string[] {
  const origins = new Set<string>()
  for (const host of hosts) {
    const bare = siteKey(host)
    for (const name of [host, bare, `www.${bare}`]) {
      origins.add(`https://${name}`)
      origins.add(`http://${name}`)
    }
  }
  return [...origins]
}
