/**
 * Commands in the address bar, typed or dictated (Windows voice typing,
 * Win+H): "gmail adresine git" opens Gmail, "kuş ara" searches for "kuş".
 * Pure text handling shared by the UI (which shows what Enter will do) and
 * the main process (which decides): nothing here opens anything, and what
 * comes out still goes through the address bar's normal decision point.
 */
import { START_CATEGORIES } from './start-sites'

export type AddressCommand =
  /** `address` is what to type instead ("https://…" of a known site, or "name.com"). */
  { kind: 'go'; address: string } | { kind: 'search'; query: string }

/** A site the user can name: the built-in start page sites, plus their own. */
export interface NamedSite {
  name: string
  url: string
}

/** Longest text looked at; longer input is never a command. */
export const MAX_COMMAND_LENGTH = 200

const ASCII: Readonly<Record<string, string>> = {
  ç: 'c',
  ğ: 'g',
  ı: 'i',
  ö: 'o',
  ş: 's',
  ü: 'u',
  â: 'a',
  î: 'i',
  û: 'u'
}

/** Lower case without Turkish letters, so "İnstagram", "Instagram" and "ınstagram" agree. */
function fold(text: string): string {
  return text.toLocaleLowerCase('tr').replace(/[çğıöşüâîû]/g, (letter) => ASCII[letter] ?? letter)
}

/** Key a site name is found by: folded, letters and digits only ("You Tube" -> "youtube"). */
function nameKey(text: string): string {
  return fold(text).replace(/[^a-z0-9]/g, '')
}

/** Other names people say for the built-in sites (folded keys -> built-in key). */
const ALIASES: Readonly<Record<string, string>> = {
  vikipedi: 'wikipedia',
  wikipedi: 'wikipedia',
  whatsapp: 'whatsappweb',
  twitter: 'x',
  hotmail: 'outlook',
  proton: 'protonmail',
  haritalar: 'googlemaps',
  maps: 'googlemaps',
  drive: 'googledrive'
}

const BUILT_IN: readonly NamedSite[] = START_CATEGORIES.flatMap((category) =>
  category.sites.map(({ name, url }) => ({ name, url }))
)

const GO_NOUNS_TO = new Set(['adresine', 'sitesine', 'sayfasina'])
const GO_NOUNS_OBJECT = new Set(['adresini', 'sitesini', 'sayfasini'])
const GO_VERBS = new Set(['git', 'gir', 'gid'])
const SEARCH_VERBS = new Set(['ara', 'arat'])

/** A bare site name that may be completed with ".com". */
const BARE_NAME = /^[a-z0-9][a-z0-9-]{0,62}$/
/** "example.com", "sub.example.co.uk" (already folded). */
const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/

function findSite(key: string, sites: readonly NamedSite[]): NamedSite | null {
  if (key === '') return null
  const wanted = ALIASES[key] ?? key
  // The user's own sites first: they named them.
  return sites.find((site) => nameKey(site.name) === wanted) ?? null
}

/**
 * The site meant by the words before "adresine git".
 * `guess`: an unknown single word may become "word.com" (only when the user
 * said clearly that it is an address).
 */
function addressOf(
  words: readonly string[],
  sites: readonly NamedSite[],
  guess: boolean
): string | null {
  if (words.length === 0) return null
  const parts = [...words]
  // "Gmail'e git": drop the case ending after the apostrophe.
  const last = parts.length - 1
  parts[last] = (parts[last] ?? '').replace(/['’][\p{L}]{1,4}$/u, '')
  const site = findSite(nameKey(parts.join(' ')), sites)
  if (site) return site.url
  // "sahibinden nokta com": a dictated address.
  const dotted = fold(parts.join(' '))
    .replace(/\s+(?:nokta|dot)\s+/g, '.')
    .replace(/\s+/g, '')
  if (DOMAIN.test(dotted)) return dotted
  if (guess && parts.length === 1 && BARE_NAME.test(dotted)) return `${dotted}.com`
  return null
}

/**
 * What a line of address bar text asks for, or null when it is not a command
 * (it is then handled like any typed text). `ownSites` are the sites the user
 * added to the start page.
 *
 *   "<site> adresine git", "<site> sitesini aç", "go to <site>"   -> go (may guess ".com")
 *   "<site> git", "<site> aç", "open <site>"                      -> go, known sites and addresses only
 *   "<words> ara", "<words> diye ara", "search for <words>"       -> search
 */
export function addressCommand(
  text: string,
  ownSites: readonly NamedSite[] = []
): AddressCommand | null {
  if (text.length > MAX_COMMAND_LENGTH) return null
  // Dictation ends sentences with a full stop.
  const words = text
    .trim()
    .replace(/[.!?…]+$/u, '')
    .split(/\s+/)
    .filter(Boolean)
  if (words.length < 2) return null
  const folded = words.map(fold)
  const sites = [...ownSites, ...BUILT_IN]
  const go = (target: readonly string[], guess: boolean): AddressCommand | null => {
    const address = addressOf(target, sites, guess)
    return address === null ? null : { kind: 'go', address }
  }
  const search = (query: readonly string[]): AddressCommand | null =>
    query.length === 0 ? null : { kind: 'search', query: query.join(' ') }

  const last = folded.at(-1) ?? ''
  const before = folded.at(-2) ?? ''

  if (words.length >= 3) {
    if (GO_NOUNS_TO.has(before) && GO_VERBS.has(last)) return go(words.slice(0, -2), true)
    if (GO_NOUNS_OBJECT.has(before) && last === 'ac') return go(words.slice(0, -2), true)
    if (folded[0] === 'go' && folded[1] === 'to') return go(words.slice(2), true)
    if (folded[0] === 'search' && folded[1] === 'for') return search(words.slice(2))
  }
  if (SEARCH_VERBS.has(last)) {
    return search(before === 'diye' ? words.slice(0, -2) : words.slice(0, -1))
  }
  // Short forms are everyday words too ("kapıyı aç"): only for sites we know.
  if (GO_VERBS.has(last) || last === 'ac') return go(words.slice(0, -1), false)
  if (folded[0] === 'open') return go(words.slice(1), false)
  return null
}

/** How a "go" address is shown before Enter: "mail.google.com", "sahibinden.com". */
export function commandAddressLabel(address: string): string {
  try {
    const url = new URL(/^https?:\/\//.test(address) ? address : `https://${address}`)
    const path = url.pathname === '/' ? '' : url.pathname
    return `${url.host.replace(/^www\./, '')}${path}`
  } catch {
    return address
  }
}
