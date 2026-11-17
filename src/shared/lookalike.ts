/**
 * Look-alike site guard: what the toolbar warning shows. Types only (the
 * sandboxed preload bundles it).
 */

/** The page's site imitates a trusted one. */
export interface LookalikeWarning {
  /** The page's site as people read it ("garantı.com"). */
  site: string
  /** The trusted site it imitates ("garantibbva.com.tr"). */
  looksLike: string
}

export const LOOKALIKE_ANSWERS = ['trust', 'dismiss'] as const
export type LookalikeAnswer = (typeof LOOKALIKE_ANSWERS)[number]

/** Upper bound for the sites the user said they trust. */
export const MAX_LOOKALIKE_TRUSTED = 1000
