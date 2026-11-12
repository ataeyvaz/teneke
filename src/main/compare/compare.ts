import { z } from 'zod'
import type {
  CommonResult,
  CompareReport,
  EngineId,
  EngineReport,
  ReadStatus,
  ResultEntry
} from '@shared/compare'
import type { RawExtraction } from './extract'

/**
 * Pure comparison logic for the dual search report. All page-derived input
 * is validated here first (it comes from a website and is untrusted).
 */

const MAX_TEXT = 300
const MAX_URL = 2048

const rawSchema = z.object({
  captcha: z.boolean(),
  results: z
    .array(
      z.object({
        href: z.string().max(MAX_URL),
        title: z.string().max(MAX_TEXT),
        sponsored: z.boolean()
      })
    )
    .max(50),
  timing: z.object({
    firstPaint: z.number().min(0).max(600_000).nullable(),
    domReady: z.number().min(0).max(600_000).nullable(),
    load: z.number().min(0).max(600_000).nullable()
  }),
  resources: z.array(z.string().max(MAX_URL)).max(500)
})

/** Validates what the in-page extractor returned; null when it is malformed. */
export function parseExtraction(raw: unknown): RawExtraction | null {
  const parsed = rawSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

/** Strips control characters so page text can never break the report layout. */
function cleanText(text: string): string {
  return text.replace(/\p{Cc}/gu, ' ').trim()
}

/** Common two-level public suffixes (e.g. "com.tr", "co.uk"); an approximation. */
const SECOND_LEVEL = new Set([
  'com',
  'net',
  'org',
  'gov',
  'edu',
  'co',
  'ac',
  'gen',
  'bel',
  'k12',
  'av',
  'web',
  'biz',
  'info',
  'tel',
  'pol',
  'name',
  'dr',
  'ne',
  'or',
  'go'
])

/**
 * Groups a host name into a "site" (roughly the registrable domain):
 * "www.trendyol.com" -> "trendyol.com", "x.y.com.tr" -> "y.com.tr".
 * Approximate (no full public suffix list); IP addresses stay as they are.
 */
export function siteOfHost(host: string): string {
  const name = host
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/^\[|\]$/g, '')
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(name) || name.includes(':')) return name
  const labels = name.split('.').filter((label) => label !== '')
  if (labels.length <= 2) return labels.join('.')
  const last = labels[labels.length - 1] ?? ''
  const second = labels[labels.length - 2] ?? ''
  const take = last.length === 2 && SECOND_LEVEL.has(second) ? 3 : 2
  return labels.slice(-take).join('.')
}

const TRACKING_PARAM = /^(?:utm_|gclid$|fbclid$|msclkid$|yclid$|mc_eid$|_hs)/i

/**
 * Turns a result link into a comparable address: unwraps the engines' own
 * redirect links, keeps only http(s), drops the #fragment and tracking
 * parameters, lower-cases the host and removes "www." and a trailing slash.
 * Returns null for anything that is not a plain web address.
 */
export function normalizeResultUrl(href: string): { url: string; site: string } | null {
  let parsed: URL
  try {
    parsed = new URL(href)
  } catch {
    return null
  }
  // Google: /url?q=<target>  DuckDuckGo: /l/?uddg=<target>
  const host = parsed.hostname.toLowerCase()
  const wrapped =
    (/(^|\.)google\.[a-z.]+$/.test(host) && parsed.pathname === '/url'
      ? (parsed.searchParams.get('q') ?? parsed.searchParams.get('url'))
      : null) ??
    (/(^|\.)duckduckgo\.com$/.test(host) && parsed.pathname === '/l/'
      ? parsed.searchParams.get('uddg')
      : null)
  if (wrapped !== null) return normalizeResultUrl(wrapped)

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
  if (parsed.username !== '' || parsed.password !== '') return null
  const cleanHost = host.replace(/^www\./, '')
  const params = [...parsed.searchParams.entries()].filter(([key]) => !TRACKING_PARAM.test(key))
  const query = params.length > 0 ? `?${new URLSearchParams(params).toString()}` : ''
  const path = parsed.pathname.replace(/\/+$/, '')
  const port = parsed.port !== '' ? `:${parsed.port}` : ''
  return { url: `${cleanHost}${port}${path}${query}`, site: siteOfHost(cleanHost) }
}

/** Sites (other than the page's own) that the page loaded something from. */
export function thirdPartySites(pageUrl: string, resources: readonly string[]): string[] {
  let pageSite: string
  try {
    pageSite = siteOfHost(new URL(pageUrl).hostname)
  } catch {
    return []
  }
  const sites = new Set<string>()
  for (const resource of resources) {
    try {
      const url = new URL(resource)
      if (url.protocol !== 'https:' && url.protocol !== 'http:') continue
      const site = siteOfHost(url.hostname)
      if (site !== pageSite) sites.add(site)
    } catch {
      // Not a URL: ignore.
    }
  }
  return [...sites].sort()
}

/** Cookies whose domain belongs to `site` (".x.trendyol.com" counts for "trendyol.com"). */
export function countCookies(
  cookieDomains: readonly string[],
  pageSite: string,
  otherSites: readonly string[]
): { firstParty: number; thirdParty: number } {
  const others = new Set(otherSites)
  let firstParty = 0
  let thirdParty = 0
  for (const domain of cookieDomains) {
    const site = siteOfHost(domain.replace(/^\./, ''))
    if (site === pageSite) firstParty++
    else if (others.has(site)) thirdParty++
  }
  return { firstParty, thirdParty }
}

export interface EngineInput {
  engine: EngineId
  name: string
  pageUrl: string
  /** False when the pane no longer shows this engine's results. */
  isSearchPage: boolean
  /** Validated extraction, or null when the page could not be read at all. */
  extraction: RawExtraction | null
  cookieDomains: readonly string[]
}

/** One engine's part of the report. */
export function buildEngineReport(input: EngineInput): EngineReport {
  const extraction = input.extraction
  let pageSite = ''
  try {
    pageSite = siteOfHost(new URL(input.pageUrl).hostname)
  } catch {
    // Keep empty: nothing counts as first party.
  }

  const results: ResultEntry[] = []
  const adSites: string[] = []
  const seen = new Set<string>()
  let firstOrganicPosition: number | null = null
  let position = 0
  for (const entry of extraction?.results ?? []) {
    const normalized = normalizeResultUrl(entry.href)
    if (!normalized) continue
    position++
    if (entry.sponsored) {
      adSites.push(normalized.site)
      continue
    }
    if (normalized.site === pageSite || seen.has(normalized.url)) continue
    seen.add(normalized.url)
    firstOrganicPosition ??= position
    results.push({
      rank: results.length + 1,
      title: cleanText(entry.title) || normalized.site,
      url: normalized.url,
      site: normalized.site
    })
  }

  let status: ReadStatus = 'ok'
  if (!input.isSearchPage) status = 'not-search'
  else if (extraction?.captcha) status = 'captcha'
  else if (!extraction || results.length === 0) status = 'unreadable'

  const others = extraction ? thirdPartySites(input.pageUrl, extraction.resources) : []
  const cookies = countCookies(input.cookieDomains, pageSite, others)
  return {
    engine: input.engine,
    name: input.name,
    pageUrl: input.pageUrl,
    status,
    results: status === 'ok' ? results : [],
    ads: {
      count: status === 'ok' ? adSites.length : 0,
      sites: status === 'ok' ? adSites : [],
      firstOrganicPosition: status === 'ok' ? firstOrganicPosition : null
    },
    privacy: {
      requestCount: extraction?.resources.length ?? 0,
      thirdPartySites: others,
      firstPartyCookies: cookies.firstParty,
      thirdPartyCookies: cookies.thirdParty
    },
    speed: {
      firstPaintMs: extraction?.timing.firstPaint ?? null,
      domReadyMs: extraction?.timing.domReady ?? null,
      loadMs: extraction?.timing.load ?? null
    }
  }
}

/** The search words, read from the left (DuckDuckGo) page's address. */
export function queryOf(pageUrl: string): string {
  try {
    return cleanText(new URL(pageUrl).searchParams.get('q') ?? '').slice(0, MAX_TEXT)
  } catch {
    return ''
  }
}

/** Puts both engines side by side: common results, results only one has. */
export function buildCompareReport(
  query: string,
  left: EngineReport,
  right: EngineReport,
  now: Date
): CompareReport {
  const rightByUrl = new Map(right.results.map((entry) => [entry.url, entry]))
  const leftUrls = new Set(left.results.map((entry) => entry.url))
  const common: CommonResult[] = []
  for (const entry of left.results) {
    const match = rightByUrl.get(entry.url)
    if (match) {
      common.push({
        url: entry.url,
        site: entry.site,
        title: entry.title,
        leftRank: entry.rank,
        rightRank: match.rank
      })
    }
  }
  const smaller = Math.min(left.results.length, right.results.length)
  const report: CompareReport = {
    query,
    createdAt: now.toISOString(),
    left,
    right,
    common,
    onlyLeft: left.results.filter((entry) => !rightByUrl.has(entry.url)),
    onlyRight: right.results.filter((entry) => !leftUrls.has(entry.url)),
    overlapPercent: smaller === 0 ? 0 : Math.round((common.length / smaller) * 100),
    possibleReasons: []
  }
  report.possibleReasons = possibleReasons(report)
  return report
}

/**
 * Plain-language possible reasons for the differences. General, publicly
 * known facts about the engines and what we measured; never a claim about
 * how either engine actually ranked these results.
 */
export function possibleReasons(report: CompareReport): string[] {
  const reasons: string[] = []
  const bothRead = report.left.status === 'ok' && report.right.status === 'ok'
  if (!bothRead) {
    reasons.push(
      'Taraflardan biri okunamadığı için sonuç karşılaştırması eksik; aşağıdaki maddeler yalnızca okunabilen tarafla ilgilidir.'
    )
  }
  if (bothRead && report.overlapPercent < 50) {
    reasons.push(
      'Sonuçların çoğu farklı. İki motor farklı dizinler kullanır: DuckDuckGo sonuçlarının önemli bir kısmını ortaklarından (ağırlıklı olarak Bing) alır, Google kendi dizinini kullanır.'
    )
  }
  if (bothRead && report.overlapPercent >= 50) {
    reasons.push(
      'Sonuçların çoğu ortak; bu konuda iki motorun dizini benzer siteleri öne çıkarıyor.'
    )
  }
  if (bothRead && report.common.some((entry) => Math.abs(entry.leftRank - entry.rightRank) >= 3)) {
    reasons.push(
      'Ortak sonuçların sırası farklı. Sıralama yöntemleri gizlidir; Google sonuçları konuma, dile ve (girişliyse) hesap geçmişine göre kişiselleştirebilir, DuckDuckGo kişiselleştirme yapmadığını belirtir.'
    )
  }
  if (report.left.ads.count !== report.right.ads.count) {
    reasons.push(
      `Reklam sayısı farklı (${report.left.name}: ${String(report.left.ads.count)}, ${report.right.name}: ${String(report.right.ads.count)}). Reklamlar arama kelimesine ve reklam verenlere göre değişir; reklamlar sonuç karşılaştırmasına dahil edilmedi.`
    )
  }
  const leftThird = report.left.privacy.thirdPartySites.length
  const rightThird = report.right.privacy.thirdPartySites.length
  if (leftThird !== rightThird) {
    reasons.push(
      `Arama sayfaları farklı sayıda başka siteye bağlandı (${report.left.name}: ${String(leftThird)}, ${report.right.name}: ${String(rightThird)}). Bu siteler içerik, reklam ya da ölçüm için olabilir; hangilerinin izleyici olduğu Faz 4'teki engelleyici listesiyle gösterilecek.`
    )
  }
  if (report.left.status === 'captcha' || report.right.status === 'captcha') {
    reasons.push(
      'Bir motor "robot değilim" doğrulaması (CAPTCHA) gösterdi; o taraftaki sonuçlar okunmadı.'
    )
  }
  return reasons
}
