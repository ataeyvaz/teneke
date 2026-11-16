/**
 * Fire button (owner decision 2026-11-16, inspired by DuckDuckGo): one click
 * deletes the browsing data of a time range. Sites the user protected
 * ("fireproof") keep their cookies and site data, so their logins stay.
 */

/** Time ranges offered in the fire dialog. */
export const FIRE_RANGES = ['hour', 'today', 'all'] as const
export type FireRange = (typeof FIRE_RANGES)[number]

/** Answers to "protect this site?" after a login: yes / never for this site / not now. */
export const FIRE_SUGGESTION_ANSWERS = ['protect', 'never', 'dismiss'] as const
export type FireSuggestionAnswer = (typeof FIRE_SUGGESTION_ANSWERS)[number]

/** Upper bound for the protected sites list (and for the "never ask" list). */
export const MAX_FIREPROOF_SITES = 1000

/** What the dialog shows before burning. */
export interface FirePreview {
  range: FireRange
  /** Sites whose data goes (visited in the range, not protected); null = every site. */
  sites: number | null
  /** The protected sites ("example.com"). */
  protectedSites: string[]
}

/** What happened. `ok` is false when a step failed (the others still ran). */
export interface FireResult {
  ok: boolean
  /** Sites whose data was deleted; null = every site. */
  sites: number | null
}
