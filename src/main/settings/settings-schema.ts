import { MAX_FIREPROOF_SITES } from '@shared/fire'
import { PDF_LAYOUTS } from '@shared/capture'
import { HISTORY_DAYS } from '@shared/history'
import { BOOKMARK_BAR_MODES } from '@shared/bookmarks'
import { TRANSLATION_LANGUAGES } from '@shared/translation'
import { isAbsolute } from 'node:path'
import { z } from 'zod'
import {
  MAX_ADBLOCK_EXCEPTIONS,
  MAX_DARK_PAGE_SITES,
  SEARCH_ENGINES,
  SECURE_DNS_PROVIDERS,
  TAB_SLEEP_MINUTES,
  RECORDING_LIMIT_MINUTES,
  UI_THEMES,
  SPELLCHECK_CHOICES,
  type Settings,
  type SettingKey
} from '@shared/settings'
import {
  CUSTOM_CATEGORY_ID,
  MAX_CUSTOM_SITES,
  MAX_PINNED_SITES,
  MAX_SITE_NAME_LENGTH,
  START_CATEGORIES
} from '@shared/start-sites'
import { analyzeAddressInput, classifyWebNavigation } from '../app/url-policy'
import { MAX_LOOKALIKE_TRUSTED } from '@shared/lookalike'

/**
 * One schema per setting. Used both when reading the database (a damaged or
 * outdated value falls back to the default) and when the UI changes a
 * setting over IPC (anything else is rejected).
 */

const noControlChars = (value: string): boolean => !/\p{Cc}/u.test(value)

const searchEngine = z.enum(
  SEARCH_ENGINES.map((engine) => engine.id) as [
    Settings['searchEngine'],
    ...Settings['searchEngine'][]
  ]
)

/** A plain http(s) address a tab may load. */
const homepage = z
  .string()
  .max(2048)
  .refine(noControlChars)
  .refine((value) => {
    try {
      const url = new URL(value)
      return (
        (url.protocol === 'https:' || url.protocol === 'http:') &&
        url.username === '' &&
        url.password === '' &&
        classifyWebNavigation(url.href) === 'allow'
      )
    } catch {
      return false
    }
  }, 'Must be an http(s) address')

/** An absolute folder path (only ever chosen in the OS folder dialog). */
const downloadDirectory = z
  .string()
  .min(1)
  .max(1024)
  .refine(noControlChars)
  .refine((value) => isAbsolute(value), 'Must be an absolute path')
  .nullable()

const weather = z.object({
  enabled: z.boolean(),
  place: z.object({
    name: z.string().trim().min(1).max(100).refine(noControlChars),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180)
  })
})

const secureDns = z.enum([
  'automatic',
  'off',
  ...SECURE_DNS_PROVIDERS.map((provider) => provider.id)
] as [Settings['secureDns'], ...Settings['secureDns'][]])

/** A site name like "example.com" (lower case, punycode for other alphabets). */
const siteName = z
  .string()
  .max(253)
  .regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{1,63}$/, 'Must be a site name')

const adBlocker = z.object({
  enabled: z.boolean(),
  allowedSites: z
    .array(siteName)
    .max(MAX_ADBLOCK_EXCEPTIONS)
    .refine((sites) => new Set(sites).size === sites.length, 'No duplicates')
})

const unique = (values: readonly string[]): boolean => new Set(values).size === values.length

const darkPageSites = z.array(siteName).max(MAX_DARK_PAGE_SITES).refine(unique, 'No duplicates')
const darkPages = z.object({
  enabled: z.boolean(),
  darkSites: darkPageSites,
  lightSites: darkPageSites
})

/** A start page category id (built-in or the user's own sites). */
const categoryId = z.enum([CUSTOM_CATEGORY_ID, ...START_CATEGORIES.map((c) => c.id)] as [
  string,
  ...string[]
])
const categoryIds = z
  .array(categoryId)
  .max(START_CATEGORIES.length + 1)
  .refine(unique, 'No duplicates')

const startPage = z.object({
  pinned: z.array(homepage).max(MAX_PINNED_SITES).refine(unique, 'No duplicates'),
  hiddenCategories: categoryIds,
  collapsedCategories: categoryIds,
  customSites: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(MAX_SITE_NAME_LENGTH).refine(noControlChars),
        url: homepage
      })
    )
    .max(MAX_CUSTOM_SITES)
    .refine((sites) => unique(sites.map((site) => site.url)), 'No duplicate addresses')
})

export const SETTING_SCHEMAS = {
  searchEngine,
  homepage,
  newTabPage: z.enum(['start', 'homepage']),
  startPage,
  layout: z.object({
    addressBar: z.enum(['top', 'bottom']),
    tabs: z.enum(['top', 'left']),
    sidebarCollapsed: z.boolean()
  }),
  translationTarget: z.enum(TRANSLATION_LANGUAGES),
  downloadDirectory,
  weather,
  dualSearch: z.boolean(),
  hideGoogleAi: z.boolean(),
  addressCommands: z.boolean(),
  secureDns,
  httpsOnly: z.boolean(),
  stripTrackingParams: z.boolean(),
  globalPrivacyControl: z.boolean(),
  fireproofSites: z
    .array(siteName)
    .max(MAX_FIREPROOF_SITES)
    .refine((sites) => new Set(sites).size === sites.length, 'No duplicates'),
  fireproofDeclined: z
    .array(siteName)
    .max(MAX_FIREPROOF_SITES)
    .refine((sites) => new Set(sites).size === sites.length, 'No duplicates'),
  adBlocker,
  tabSleepMinutes: z.union(
    TAB_SLEEP_MINUTES.map((m) => z.literal(m)) as [
      z.ZodLiteral<Settings['tabSleepMinutes']>,
      ...z.ZodLiteral<Settings['tabSleepMinutes']>[]
    ]
  ),
  recordingLimitMinutes: z.union(
    RECORDING_LIMIT_MINUTES.map((m) => z.literal(m)) as [
      z.ZodLiteral<Settings['recordingLimitMinutes']>,
      ...z.ZodLiteral<Settings['recordingLimitMinutes']>[]
    ]
  ),
  pdfLayout: z.enum(PDF_LAYOUTS),
  historyDays: z.union(
    HISTORY_DAYS.map((d) => z.literal(d)) as [
      z.ZodLiteral<Settings['historyDays']>,
      ...z.ZodLiteral<Settings['historyDays']>[]
    ]
  ),
  searchSuggestions: z.boolean(),
  bookmarkBar: z.enum(BOOKMARK_BAR_MODES),
  theme: z.enum(UI_THEMES),
  spellcheck: z.enum(SPELLCHECK_CHOICES),
  darkPages,
  restoreSession: z.boolean(),
  safeBrowsing: z.boolean(),
  lookalikeGuard: z.boolean(),
  cookieBanners: z.boolean(),
  chromeBookmarksFollow: z.boolean(),
  historyTextSearch: z.boolean(),
  lookalikeTrusted: z.array(siteName).max(MAX_LOOKALIKE_TRUSTED).refine(unique, 'No duplicates'),
  parallelDownloads: z.boolean()
} satisfies { [K in SettingKey]: z.ZodType<Settings[K]> }

export function isSettingKey(value: unknown): value is SettingKey {
  return typeof value === 'string' && Object.hasOwn(SETTING_SCHEMAS, value)
}

/**
 * Validates a value for `key`. The result says whether it is acceptable
 * separately from the value, because null itself is a valid value of some
 * settings (downloadDirectory: "ask every time").
 */
export function parseSetting<K extends SettingKey>(
  key: K,
  value: unknown
): { ok: true; value: Settings[K] } | { ok: false } {
  // The map above is checked (`satisfies`) to pair every key with a schema of
  // that key's type, so the result has the key's type.
  const schema: z.ZodType = SETTING_SCHEMAS[key]
  const parsed = schema.safeParse(value)
  return parsed.success ? { ok: true, value: parsed.data as Settings[K] } : { ok: false }
}

/**
 * Start page arrangement from the UI: each added site's address goes through
 * the address bar's decision point ("example.com" -> "https://example.com/").
 * null when one of them is a search, not an address. Everything else is left
 * for the setting's own schema to check.
 */
export function normalizeCustomSites(value: unknown, searchTemplate: string): unknown {
  if (typeof value !== 'object' || value === null) return value
  const sites: unknown = (value as { customSites?: unknown }).customSites
  // Too many sites: refused by the schema without parsing any of them.
  if (!Array.isArray(sites) || sites.length > MAX_CUSTOM_SITES) return value
  const normalized: unknown[] = []
  for (const site of sites as unknown[]) {
    if (typeof site !== 'object' || site === null) return value
    const url: unknown = (site as { url?: unknown }).url
    if (typeof url !== 'string') return value
    const input = analyzeAddressInput(url, searchTemplate)
    if (input.kind !== 'url' || input.url === 'about:blank') return null
    normalized.push({ ...site, url: input.url })
  }
  return { ...value, customSites: normalized }
}
