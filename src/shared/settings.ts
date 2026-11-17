import type { PdfLayout } from './capture'
import type { HistoryDays } from './history'
import type { BookmarkBarMode } from './bookmarks'
import type { TranslationLanguage } from './translation'
/**
 * User settings: shape, choices and defaults. Types and constants only (the
 * preload bundles this file); validation lives in src/main/settings (zod).
 */

import { DEFAULT_PINNED_SITES } from './start-sites'

export const SEARCH_ENGINES = [
  { id: 'duckduckgo', name: 'DuckDuckGo', template: 'https://duckduckgo.com/?q=%s' },
  { id: 'google', name: 'Google', template: 'https://www.google.com/search?q=%s' },
  { id: 'bing', name: 'Bing', template: 'https://www.bing.com/search?q=%s' },
  { id: 'startpage', name: 'Startpage', template: 'https://www.startpage.com/sp/search?query=%s' },
  { id: 'brave', name: 'Brave Search', template: 'https://search.brave.com/search?q=%s' }
] as const

export type SearchEngineId = (typeof SEARCH_ENGINES)[number]['id']

/** Encrypted DNS (DNS-over-HTTPS) providers the user can pick. */
export const SECURE_DNS_PROVIDERS = [
  {
    id: 'cloudflare',
    name: 'Cloudflare (1.1.1.1)',
    template: 'https://cloudflare-dns.com/dns-query'
  },
  {
    id: 'quad9',
    name: 'Quad9 (zararlı siteleri de engeller)',
    template: 'https://dns.quad9.net/dns-query'
  },
  { id: 'google', name: 'Google (8.8.8.8)', template: 'https://dns.google/dns-query' }
] as const

/**
 * automatic: encrypted when the computer's DNS provider supports it, plain
 * otherwise (Chromium's default). A provider: only that provider, always
 * encrypted. off: plain DNS.
 */
export type SecureDnsChoice = 'automatic' | 'off' | (typeof SECURE_DNS_PROVIDERS)[number]['id']

/** A place for the title bar weather (chosen by the user from a search). */
export interface WeatherPlace {
  /** Shown in the title bar, e.g. "İstanbul" or "Kadıköy, İstanbul". */
  name: string
  latitude: number
  longitude: number
}

/** What a new tab (and the first tab at start) shows. */
export type NewTabPage = 'start' | 'homepage'

/** A site the user added to the start page. */
export interface CustomSite {
  name: string
  /** http(s) address. */
  url: string
}

/** The user's start page arrangement. Sites are referred to by address. */
export interface StartPageSettings {
  /** "Sık kullanılanlar", in order (at most MAX_PINNED_SITES). */
  pinned: string[]
  /** Categories the user hid (ids from START_CATEGORIES, or "custom"). */
  hiddenCategories: string[]
  /** Categories folded shut. */
  collapsedCategories: string[]
  customSites: CustomSite[]
}

/**
 * Where the browser's own bars go. The tab strip stays at the top when the
 * address bar moves down (owner's choice 2026-11-13); left tabs are a
 * vertical list that can be narrowed to icons only.
 */
export interface LayoutSettings {
  addressBar: 'top' | 'bottom'
  tabs: 'top' | 'left'
  /** Left tabs show icons only. */
  sidebarCollapsed: boolean
}

/** Spelling check in text boxes of websites: Turkish, Turkish + English, or off. */
export const SPELLCHECK_CHOICES = ['tr', 'tr-en', 'off'] as const
export type SpellcheckChoice = (typeof SPELLCHECK_CHOICES)[number]

/** Teneke's interface colours: dark, light, or as Windows' app setting. */
export const UI_THEMES = ['dark', 'light', 'system'] as const
export type UiTheme = (typeof UI_THEMES)[number]

/**
 * Dark mode for websites: the general switch, and the user's choice for
 * single sites (right-click menu), which wins over it.
 */
export interface DarkPagesSetting {
  enabled: boolean
  /** Sites ("example.com", covers subdomains) always made dark. */
  darkSites: string[]
  /** Sites never made dark ("never" wins when both cover a page). */
  lightSites: string[]
}

/** Upper bound for each of the dark mode site lists. */
export const MAX_DARK_PAGE_SITES = 1000

export interface Settings {
  /** Engine for searches typed into the address bar. */
  searchEngine: SearchEngineId
  /** Page a new tab opens when `newTabPage` is "homepage" (http/https). */
  homepage: string
  /** New tabs show the browser's start page, or open `homepage`. */
  newTabPage: NewTabPage
  startPage: StartPageSettings
  layout: LayoutSettings
  /** Language pages are translated into (on-device: English <-> Turkish). */
  translationTarget: TranslationLanguage
  /** Folder downloads are saved to; null = ask every time (Chromium's dialog). */
  downloadDirectory: string | null
  weather: { enabled: boolean; place: WeatherPlace }
  /** Dual search switch (DuckDuckGo and Google side by side). */
  dualSearch: boolean
  /** Open every Google search in its plain "Web" view, without AI Overview / AI Mode. */
  hideGoogleAi: boolean
  /**
   * The address bar understands commands, typed or dictated: "gmail adresine
   * git", "kuş ara" (shared/address-commands.ts).
   */
  addressCommands: boolean
  /** Encrypted DNS (DNS-over-HTTPS). */
  secureDns: SecureDnsChoice
  /** Upgrade http:// pages to https://; warn when a site has no HTTPS. */
  httpsOnly: boolean
  /** Privacy shield: remove tracking labels (utm_source, fbclid, gclid...) from page addresses. */
  stripTrackingParams: boolean
  /** Privacy shield: tell sites "do not sell or share my data" (Global Privacy Control). */
  globalPrivacyControl: boolean
  /** Fire button: sites ("example.com") whose cookies and site data are never burnt. */
  fireproofSites: string[]
  /** Sites for which the user said "never ask" to the login suggestion. */
  fireproofDeclined: string[]
  /**
   * Ad and tracker blocker; `allowedSites` are sites ("example.com", covers
   * subdomains) where the user turned it off.
   */
  adBlocker: { enabled: boolean; allowedSites: string[] }
  /** Hidden tabs are put to sleep after this many minutes (0 = never). */
  tabSleepMinutes: TabSleepMinutes
  /** A screen recording stops by itself after this many minutes. */
  recordingLimitMinutes: RecordingLimitMinutes
  /** Page layout of the last PDF made from screenshots (asked each time). */
  pdfLayout: PdfLayout
  /** Days visits stay in the history (0 = until deleted). */
  historyDays: HistoryDays
  /**
   * Suggestions from the search engine while typing in the address bar (what
   * is typed goes to the engine). History and bookmark suggestions are local.
   */
  searchSuggestions: boolean
  /** Where the bookmark bar shows. */
  bookmarkBar: BookmarkBarMode
  /** Colours of Teneke's own interface (websites keep following Windows). */
  theme: UiTheme
  /** Red underline + right-click suggestions in websites' text boxes. */
  spellcheck: SpellcheckChoice
  /** Websites shown dark (colours turned around; pictures and videos kept). */
  darkPages: DarkPagesSetting
  /** At startup, open the tabs that were open when the browser closed. */
  restoreSession: boolean
  /** Warn before deceptive (phishing) and malicious sites (lists checked on this computer). */
  safeBrowsing: boolean
  /**
   * Keep the text of visited pages (on this computer) so the history can be
   * searched by what a page said. Not for login pages, banks, e-mail, state
   * sites or sites with a saved password.
   */
  historyTextSearch: boolean
  /** Answer cookie banners with "reject" / "only necessary" (never "accept"). */
  cookieBanners: boolean
  /** On startup, take bookmarks added in Chrome (its file on this computer) since last time. */
  chromeBookmarksFollow: boolean
  /** Warn when a page's address imitates a trusted site (saved password, bookmark, well-known). */
  lookalikeGuard: boolean
  /** Sites the user said they trust despite the look-alike warning ("example.com"). */
  lookalikeTrusted: string[]
  /** Download big files over several connections at once (applies after a restart). */
  parallelDownloads: boolean
}

/** Choices for tab sleeping, in minutes (0 = never). */
export const TAB_SLEEP_MINUTES = [0, 15, 30, 60, 120] as const
export type TabSleepMinutes = (typeof TAB_SLEEP_MINUTES)[number]

/** Choices for the screen recording time limit, in minutes (no "unlimited"). */
export const RECORDING_LIMIT_MINUTES = [1, 5, 10, 15, 30, 60] as const
export type RecordingLimitMinutes = (typeof RECORDING_LIMIT_MINUTES)[number]

/** Upper bound for the ad blocker's site exceptions. */
export const MAX_ADBLOCK_EXCEPTIONS = 1000

export type SettingKey = keyof Settings

export const DEFAULT_SETTINGS: Settings = {
  searchEngine: 'duckduckgo',
  homepage: 'https://duckduckgo.com/',
  newTabPage: 'start',
  startPage: {
    pinned: [...DEFAULT_PINNED_SITES],
    hiddenCategories: [],
    collapsedCategories: [],
    customSites: []
  },
  downloadDirectory: null,
  layout: { addressBar: 'top', tabs: 'top', sidebarCollapsed: false },
  translationTarget: 'tr',
  weather: {
    enabled: true,
    place: { name: 'İstanbul', latitude: 41.01, longitude: 28.98 }
  },
  dualSearch: false,
  // The owner asked for Google without AI answers (2026-11-12).
  hideGoogleAi: true,
  // The owner asked for voice commands in the address bar (2026-11-15).
  addressCommands: true,
  secureDns: 'automatic',
  httpsOnly: true,
  // Owner decision 2026-11-16: privacy shields on by default.
  stripTrackingParams: true,
  globalPrivacyControl: true,
  fireproofSites: [],
  fireproofDeclined: [],
  adBlocker: { enabled: true, allowedSites: [] },
  // The owner's computer has 7.9 GB of memory; 30 minutes like Chrome's saver.
  tabSleepMinutes: 30,
  // A forgotten recording must not fill the disk (~37 MB a minute; owner request 2026-11-14).
  recordingLimitMinutes: 10,
  // Owner decision 2026-11-14: A4 unless chosen otherwise; the last choice is kept.
  pdfLayout: 'a4',
  // Owner decisions 2026-11-15: 90 days like Chrome; engine suggestions on.
  historyDays: 90,
  searchSuggestions: true,
  // Owner decision 2026-11-15: on new tabs only (Ctrl+Shift+B: always).
  bookmarkBar: 'new-tab',
  // 2026-11-16: the look Teneke always had; light and "follow Windows" are choices.
  theme: 'dark',
  // 2026-11-17 (owner: "yazım önerilerini ekle"): Turkish, as before the setting.
  spellcheck: 'tr',
  // 2026-11-17 (owner: "dark reader özelliğini ekleyelim"): off until switched on.
  darkPages: { enabled: false, darkSites: [], lightSites: [] },
  // Owner decision 2026-11-15: continue where you left off.
  restoreSession: true,
  safeBrowsing: true,
  // Owner request 2026-11-17 ("geçmişte metin araması"): on.
  historyTextSearch: true,
  // Owner request 2026-11-17 ("çerez pencerelerini kendiliğinden reddet"): on.
  cookieBanners: true,
  // Owner decision 2026-11-17 ("B olsun"): off until bookmarks are first taken from Chrome.
  chromeBookmarksFollow: false,
  // Owner request 2026-11-17 ("benzer site kalkanı"): on.
  lookalikeGuard: true,
  lookalikeTrusted: [],
  // Owner decision 2026-11-12: experimental, off by default.
  parallelDownloads: false
}

/** Search URL template of an engine ("%s" is the encoded query). */
export function searchTemplateOf(id: SearchEngineId): string {
  return SEARCH_ENGINES.find((engine) => engine.id === id)?.template ?? SEARCH_ENGINES[0].template
}
