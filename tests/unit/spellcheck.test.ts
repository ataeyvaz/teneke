import { describe, expect, it } from 'vitest'
import { SPELLCHECK_CHOICES, DEFAULT_SETTINGS } from '../../src/shared/settings'
import { spellcheckLanguages } from '../../src/main/sessions/spellcheck'

describe('spellcheckLanguages', () => {
  it('Turkish by default, Turkish + English, or off', () => {
    expect(DEFAULT_SETTINGS.spellcheck).toBe('tr')
    expect(spellcheckLanguages('tr')).toEqual(['tr'])
    expect(spellcheckLanguages('tr-en')).toEqual(['tr', 'en-US'])
    expect(spellcheckLanguages('off')).toBeNull()
  })

  it('every choice has an answer', () => {
    for (const choice of SPELLCHECK_CHOICES) expect(() => spellcheckLanguages(choice)).not.toThrow()
  })
})
