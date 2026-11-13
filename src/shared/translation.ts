/**
 * Page translation (on-device, Mozilla Bergamot). Only English <-> Turkish
 * for now (user decision 2026-11-13); other languages open in Google
 * Translate instead.
 */
export const TRANSLATION_LANGUAGES = ['en', 'tr'] as const
export type TranslationLanguage = (typeof TRANSLATION_LANGUAGES)[number]

export const TRANSLATION_PAIRS = ['en-tr', 'tr-en'] as const
export type TranslationPair = (typeof TRANSLATION_PAIRS)[number]

/** What the address bar's translate button may do. */
export const TRANSLATE_ACTIONS = ['translate', 'restore', 'google'] as const
export type TranslateAction = (typeof TRANSLATE_ACTIONS)[number]

/**
 * Translation offer of a tab. `language` is the detected page language
 * ("other": neither English nor Turkish -> Google Translate is offered).
 */
export interface TabTranslation {
  language: TranslationLanguage | 'other'
  target: TranslationLanguage
  status: 'idle' | 'downloading' | 'translating' | 'translated' | 'failed'
}

export function pairOf(from: TranslationLanguage, to: TranslationLanguage): TranslationPair | null {
  const pair = `${from}-${to}`
  return (TRANSLATION_PAIRS as readonly string[]).includes(pair) ? (pair as TranslationPair) : null
}
