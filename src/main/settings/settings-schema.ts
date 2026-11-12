import { isAbsolute } from 'node:path'
import { z } from 'zod'
import {
  MAX_ADBLOCK_EXCEPTIONS,
  SEARCH_ENGINES,
  SECURE_DNS_PROVIDERS,
  TAB_SLEEP_MINUTES,
  type Settings,
  type SettingKey
} from '@shared/settings'
import { classifyWebNavigation } from '../app/url-policy'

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

export const SETTING_SCHEMAS = {
  searchEngine,
  homepage,
  downloadDirectory,
  weather,
  dualSearch: z.boolean(),
  hideGoogleAi: z.boolean(),
  secureDns,
  httpsOnly: z.boolean(),
  adBlocker,
  tabSleepMinutes: z.union(
    TAB_SLEEP_MINUTES.map((m) => z.literal(m)) as [
      z.ZodLiteral<Settings['tabSleepMinutes']>,
      ...z.ZodLiteral<Settings['tabSleepMinutes']>[]
    ]
  )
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
