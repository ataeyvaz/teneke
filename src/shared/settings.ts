/**
 * User settings: shape, choices and defaults. Types and constants only (the
 * preload bundles this file); validation lives in src/main/settings (zod).
 */

export const SEARCH_ENGINES = [
  { id: 'duckduckgo', name: 'DuckDuckGo', template: 'https://duckduckgo.com/?q=%s' },
  { id: 'google', name: 'Google', template: 'https://www.google.com/search?q=%s' },
  { id: 'bing', name: 'Bing', template: 'https://www.bing.com/search?q=%s' },
  { id: 'startpage', name: 'Startpage', template: 'https://www.startpage.com/sp/search?query=%s' },
  { id: 'brave', name: 'Brave Search', template: 'https://search.brave.com/search?q=%s' }
] as const

export type SearchEngineId = (typeof SEARCH_ENGINES)[number]['id']

/** A place for the title bar weather (chosen by the user from a search). */
export interface WeatherPlace {
  /** Shown in the title bar, e.g. "İstanbul" or "Kadıköy, İstanbul". */
  name: string
  latitude: number
  longitude: number
}

export interface Settings {
  /** Engine for searches typed into the address bar. */
  searchEngine: SearchEngineId
  /** Page a new tab opens (http/https). */
  homepage: string
  /** Folder downloads are saved to; null = ask every time (Chromium's dialog). */
  downloadDirectory: string | null
  weather: { enabled: boolean; place: WeatherPlace }
  /** Dual search switch (DuckDuckGo and Google side by side). */
  dualSearch: boolean
  /** Open every Google search in its plain "Web" view, without AI Overview / AI Mode. */
  hideGoogleAi: boolean
}

export type SettingKey = keyof Settings

export const DEFAULT_SETTINGS: Settings = {
  searchEngine: 'duckduckgo',
  homepage: 'https://duckduckgo.com/',
  downloadDirectory: null,
  weather: {
    enabled: true,
    place: { name: 'İstanbul', latitude: 41.01, longitude: 28.98 }
  },
  dualSearch: false,
  // The owner asked for Google without AI answers (2026-11-12).
  hideGoogleAi: true
}

/** Search URL template of an engine ("%s" is the encoded query). */
export function searchTemplateOf(id: SearchEngineId): string {
  return SEARCH_ENGINES.find((engine) => engine.id === id)?.template ?? SEARCH_ENGINES[0].template
}
