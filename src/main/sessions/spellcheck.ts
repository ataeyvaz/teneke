import type { Session } from 'electron'
import type { SpellcheckChoice } from '@shared/settings'

/**
 * Spelling languages of each choice in Settings → "Yazım denetimi"; null =
 * off. Turkish uses Windows' own checker on this computer (measured
 * 2026-11-17: no download). Other languages Windows does not check are
 * Hunspell dictionaries Chromium downloads once from Google's servers (the
 * settings text says so).
 */
export function spellcheckLanguages(choice: SpellcheckChoice): string[] | null {
  switch (choice) {
    case 'tr':
      return ['tr']
    case 'tr-en':
      return ['tr', 'en-US']
    case 'off':
      return null
  }
}

/** Applies the choice to a websites' session (normal or private). */
export function applySpellcheck(session: Session, choice: SpellcheckChoice): void {
  const languages = spellcheckLanguages(choice)
  try {
    // Only when it changes (nothing to do for the default "on").
    const on = languages !== null
    if (session.isSpellCheckerEnabled() !== on) session.setSpellCheckerEnabled(on)
    if (languages) {
      const available = new Set(session.availableSpellCheckerLanguages)
      session.setSpellCheckerLanguages(languages.filter((language) => available.has(language)))
    }
  } catch (error) {
    console.error('[spellcheck] Could not apply the spelling setting:', error)
  }
}
