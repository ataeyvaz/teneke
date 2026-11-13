import type { TranslationLanguage } from '@shared/translation'

/**
 * Page language for the translate offer. Pages often carry a wrong `lang`
 * attribute (templates left on "en"), so the text decides when there is
 * enough of it; the attribute is the fallback. Only English and Turkish are
 * told apart; anything else with a clear `lang` is "other".
 */
export type DetectedLanguage = TranslationLanguage | 'other' | null

const WORDS: Record<TranslationLanguage, ReadonlySet<string>> = {
  en: new Set(
    'the and of to is in for with that you this are on was be it as at by from have not your'.split(
      ' '
    )
  ),
  tr: new Set(
    've bir bu için ile da de çok olarak daha gibi en ama olan kadar sonra ne her mi değil'.split(
      ' '
    )
  )
}

/** Enough recognised words to trust the text over the attribute. */
const MIN_HITS = 8

export function detectLanguage(langAttribute: string, text: string): DetectedLanguage {
  const words = text
    .toLocaleLowerCase('tr')
    .split(/[^\p{L}]+/u)
    .filter((word) => word.length > 0)
    .slice(0, 600)
  const hits = { en: 0, tr: 0 }
  for (const word of words) {
    if (WORDS.en.has(word)) hits.en++
    if (WORDS.tr.has(word)) hits.tr++
  }
  // Turkish letters are a strong hint on their own.
  hits.tr += Math.min(MIN_HITS, (text.match(/[ğışĞİŞ]/gu)?.length ?? 0) / 4)
  const share = (count: number): number => count / Math.max(1, words.length)
  if (hits.en >= MIN_HITS && hits.en > hits.tr * 2 && share(hits.en) > 0.08) return 'en'
  if (hits.tr >= MIN_HITS && hits.tr > hits.en * 2 && share(hits.tr) > 0.05) return 'tr'

  const lang = langAttribute.trim().toLowerCase().split(/[-_]/)[0] ?? ''
  if (!/^[a-z]{2,3}$/.test(lang)) return null
  if (lang === 'en' || lang === 'tr') return words.length >= 20 ? lang : null
  // Another language by its attribute; but a page full of English/Turkish
  // words is not that language.
  return hits.en >= MIN_HITS || hits.tr >= MIN_HITS ? null : 'other'
}
