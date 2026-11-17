/**
 * Look-alike site guard (owner request 2026-11-17): warns when a page's
 * address imitates a site the user trusts — one with a saved password, a
 * bookmark, or a well-known bank / state / shopping site. Fake bank and
 * e-Devlet pages are the most common fraud, and brand-new fake sites are
 * often not on any blocklist yet; this check needs no list and runs on this
 * computer only.
 *
 * Three ways an address imitates a trusted one ("garanti.com.tr" here):
 *  - same name with look-alike letters or another ending: "garantı.com",
 *    "gаranti.com" (Cyrillic а), "garanti.com" ;
 *  - one or two letters off: "garnati.com.tr", "garantii.com" ;
 *  - the name inside another address: "garanti-giris.com",
 *    "garanti.com.tr.guvenli-giris.xyz".
 */
import { domainToUnicode } from 'node:url'
import { loginSite } from '../fire/login-watch'

/** Well-known sites people are tricked into "logging in" to (owner: Turkey first). */
export const KNOWN_SITES: readonly string[] = [
  'turkiye.gov.tr',
  'ziraatbank.com.tr',
  'isbank.com.tr',
  'garantibbva.com.tr',
  'akbank.com',
  'yapikredi.com.tr',
  'halkbank.com.tr',
  'vakifbank.com.tr',
  'qnb.com.tr',
  'denizbank.com',
  'enpara.com',
  'kuveytturk.com.tr',
  'ingbank.com.tr',
  'papara.com',
  'paypal.com',
  'google.com',
  'gmail.com',
  'youtube.com',
  'apple.com',
  'icloud.com',
  'microsoft.com',
  'outlook.com',
  'facebook.com',
  'instagram.com',
  'whatsapp.com',
  'twitter.com',
  'linkedin.com',
  'netflix.com',
  'amazon.com',
  'amazon.com.tr',
  'hepsiburada.com',
  'trendyol.com',
  'sahibinden.com',
  'yurticikargo.com',
  'araskargo.com.tr',
  'mngkargo.com.tr',
  'turkcell.com.tr',
  'turktelekom.com.tr',
  'vodafone.com.tr',
  'btcturk.com',
  'binance.com',
  'steampowered.com'
]

/**
 * Real addresses of the same companies that carry their names ("google"
 * inside googleusercontent.com): trusted, so they are never warned about.
 */
export const RELATED_SITES: readonly string[] = [
  'google.com.tr',
  'googleusercontent.com',
  'googleapis.com',
  'googlevideo.com',
  'withgoogle.com',
  'youtube-nocookie.com',
  'microsoftonline.com',
  'office.com',
  'live.com',
  'icloud-content.com',
  'paypalobjects.com',
  'whatsapp.net',
  'amazonaws.com',
  'netflix.net',
  'steamcommunity.com',
  'githubusercontent.com',
  'facebook.net'
]

/** Ordinary words that are also site names: never matched inside other addresses. */
const GENERIC_NAMES: readonly string[] = ['turkiye', 'outlook']

/** Shorter names match too much by accident ("ptt", "n11"): exact look-alikes only. */
const MIN_FUZZY_LENGTH = 5
/** A trusted name inside another address counts from this length. */
const MIN_CONTAINED_LENGTH = 6

/** Letters that look the same, mapped to one plain form (Cyrillic, Greek, Turkish, digits). */
const CONFUSABLES: Readonly<Record<string, string>> = {
  а: 'a',
  е: 'e',
  о: 'o',
  р: 'p',
  с: 'c',
  у: 'y',
  х: 'x',
  к: 'k',
  м: 'm',
  т: 't',
  в: 'b',
  н: 'h',
  і: 'l',
  ӏ: 'l',
  ј: 'j',
  ԁ: 'd',
  һ: 'h',
  ѕ: 's',
  ο: 'o',
  α: 'a',
  ν: 'v',
  ρ: 'p',
  τ: 't',
  ι: 'l',
  κ: 'k',
  ı: 'l',
  i: 'l',
  '1': 'l',
  '|': 'l',
  '0': 'o',
  '3': 'e',
  '5': 's',
  '@': 'a',
  ɡ: 'g'
}

/** One plain form for names that look alike: "Garantı-BBVA" -> "garantlbbva". */
export function skeleton(name: string): string {
  const plain = name.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
  let out = ''
  for (const char of plain) out += CONFUSABLES[char] ?? char
  return out.replace(/[-_.]/g, '').replace(/rn/g, 'm').replace(/vv/g, 'w')
}

/** Edits (insert, delete, change, swap neighbours) between two names. */
export function editDistance(a: string, b: string): number {
  const rows = a.length + 1
  const cols = b.length + 1
  const d: number[][] = Array.from({ length: rows }, (_, i) =>
    Array.from({ length: cols }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
  )
  const at = (i: number, j: number): number => d[i]?.[j] ?? 0
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let best = Math.min(at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, at(i - 2, j - 2) + 1)
      }
      const row = d[i]
      if (row) row[j] = best
    }
  }
  return at(a.length, b.length)
}

/** "garanti.com.tr" -> "garanti" (the registered name without its ending). */
function brandOf(site: string): string {
  return site.split('.')[0] ?? site
}

export interface LookalikeMatch {
  /** The page's site as people read it ("garantı.com"). */
  site: string
  /** The trusted site it imitates ("garantibbva.com.tr"). */
  looksLike: string
}

/**
 * Whether `hostname` imitates one of `trusted` (site names like
 * "example.com.tr"). null for trusted sites themselves, their subdomains,
 * addresses without a site name (IP, localhost) and `allowed` sites.
 */
export function lookalikeOf(
  hostname: string,
  trusted: readonly string[],
  allowed: readonly string[] = []
): LookalikeMatch | null {
  const site = loginSite(hostname)
  if (site === null || allowed.includes(site)) return null
  const patterns = new Set(trusted)
  if (patterns.has(site) || RELATED_SITES.includes(site)) return null
  const unicodeHost = domainToUnicode(hostname) || hostname
  const unicodeSite = domainToUnicode(site) || site
  const pageBrand = skeleton(brandOf(unicodeSite))
  // Every part of the address apart from the ending, hyphens joined: a name
  // hidden in a subdomain or between hyphens shows up here.
  const ending = site.split('.').length - 1
  const labels = unicodeHost.split('.')
  const parts = labels.slice(0, Math.max(1, labels.length - ending)).map(skeleton)
  const wholeParts = labels
    .slice(0, Math.max(1, labels.length - ending))
    .flatMap((label) => label.split('-'))
    .map(skeleton)
  for (const other of patterns) {
    const brand = skeleton(brandOf(other))
    if (brand.length < 3) continue
    const match = { site: unicodeSite, looksLike: other }
    if (pageBrand === brand) return match
    if (brand.length >= MIN_FUZZY_LENGTH) {
      const allowedEdits = brand.length >= 9 ? 2 : 1
      if (Math.abs(pageBrand.length - brand.length) <= allowedEdits) {
        if (editDistance(pageBrand, brand) <= allowedEdits) return match
      }
    }
    if (brand.length >= MIN_CONTAINED_LENGTH) {
      // An ordinary word only as a whole part ("turkiye.gov.com", not "turkiyefinans").
      const generic = GENERIC_NAMES.some((name) => skeleton(name) === brand)
      if (generic ? wholeParts.includes(brand) : parts.some((part) => part.includes(brand))) {
        return match
      }
    }
  }
  return null
}
