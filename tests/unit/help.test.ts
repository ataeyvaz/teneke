import { describe, expect, it } from 'vitest'
import { shortcutOf } from '../../src/main/app/shortcuts'
import { HELP_TOPICS, searchHelp } from '../../src/renderer/src/lib/help-topics'
import {
  SETTINGS_SECTIONS,
  settingsSectionDomId,
  settingsSectionTitle
} from '../../src/renderer/src/lib/settings-sections'

const recipes = HELP_TOPICS.flatMap((topic) => topic.recipes)

describe('help topics', () => {
  it('have unique ids and titles', () => {
    expect(new Set(HELP_TOPICS.map((topic) => topic.id)).size).toBe(HELP_TOPICS.length)
    expect(new Set(HELP_TOPICS.map((topic) => topic.title)).size).toBe(HELP_TOPICS.length)
  })

  it('every topic says something: recipes with steps, or a shortcut table', () => {
    for (const topic of HELP_TOPICS) {
      expect(topic.summary.trim()).not.toBe('')
      expect(topic.recipes.length + (topic.shortcuts?.length ?? 0)).toBeGreaterThan(0)
      for (const recipe of topic.recipes) {
        expect(recipe.heading.trim()).not.toBe('')
        expect(recipe.steps.length).toBeGreaterThan(0)
        for (const step of recipe.steps) expect(step.trim()).not.toBe('')
      }
      // Headings are list keys and screen reader names inside a topic.
      const headings = topic.recipes.map((recipe) => recipe.heading)
      expect(new Set(headings).size).toBe(headings.length)
    }
  })

  it('every "open this setting" link points at a real settings section', () => {
    const known = new Set<string>(SETTINGS_SECTIONS.map((section) => section.id))
    const linked = recipes.flatMap((recipe) => (recipe.setting ? [recipe.setting] : []))
    expect(linked.length).toBeGreaterThan(0)
    for (const id of linked) expect(known.has(id)).toBe(true)
  })

  it('every settings section can be reached from help', () => {
    const linked = new Set(recipes.map((recipe) => recipe.setting))
    for (const section of SETTINGS_SECTIONS) expect(linked.has(section.id)).toBe(true)
  })

  it('a recipe that links a setting names it the way the settings panel does', () => {
    for (const recipe of recipes) {
      if (!recipe.setting) continue
      const title = settingsSectionTitle(recipe.setting)
      expect(recipe.steps.join(' ')).toContain(`“${title}”`)
    }
  })

  it('the shortcut table lists F1, and F1 really is the help shortcut', () => {
    const table = HELP_TOPICS.find((topic) => topic.id === 'shortcuts')?.shortcuts ?? []
    expect(table.find(([keys]) => keys === 'F1')?.[1]).toBe('Yardım')
    const press = (key: string): ReturnType<typeof shortcutOf> =>
      shortcutOf({ type: 'keyDown', key, control: false, alt: false, shift: false, meta: false })
    expect(press('F1')).toBe('help')
  })
})

describe('settings sections', () => {
  it('have unique ids and titles, and a DOM id each', () => {
    expect(new Set(SETTINGS_SECTIONS.map((section) => section.id)).size).toBe(
      SETTINGS_SECTIONS.length
    )
    expect(new Set(SETTINGS_SECTIONS.map((section) => section.title)).size).toBe(
      SETTINGS_SECTIONS.length
    )
    expect(settingsSectionDomId('downloads')).toBe('settings-downloads')
    expect(settingsSectionTitle('new-tab')).toBe('Yeni sekme ve ana sayfa')
  })
})

describe('searchHelp', () => {
  const ids = (query: string): string[] => searchHelp(query).map((topic) => topic.id)

  it('an empty search shows every topic, in order', () => {
    expect(ids('')).toEqual(HELP_TOPICS.map((topic) => topic.id))
    expect(ids('   ')).toHaveLength(HELP_TOPICS.length)
  })

  it('finds topics by words in their recipes', () => {
    expect(ids('pop-up')).toContain('permissions')
    expect(ids('kamera')).toContain('permissions')
    expect(ids('ana sayfa')).toContain('start-page')
    expect(ids('Ctrl+T')).toContain('shortcuts')
  })

  it('needs every word, in any order', () => {
    expect(ids('klasör indirme')).toEqual(['downloads'])
    expect(ids('kamera zzzz')).toEqual([])
  })

  it('ignores letter case the Turkish way', () => {
    expect(ids('İNDİRMELER')).toContain('downloads')
    expect(ids('indirmeler')).toContain('downloads')
    expect(ids('GÖRÜNÜM')).toContain('layout')
  })
})
