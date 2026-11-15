// Help and how-to pages: opened from the settings or with F1; every "open
// this setting" link must land on the right section of the settings.
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { HELP_TOPICS } from '../../src/renderer/src/lib/help-topics'
import {
  settingsSectionDomId,
  settingsSectionTitle
} from '../../src/renderer/src/lib/settings-sections'
import {
  keyPress,
  launchApp,
  sendInput,
  startTestSite,
  tabUrl,
  typeAddress,
  uiPage,
  visibleSiteViews,
  type TestSite
} from './helpers'

let app: ElectronApplication
let site: TestSite
let ui: Page
let help: Locator
let settings: Locator

test.beforeAll(async () => {
  site = await startTestSite()
  app = await launchApp()
  ui = await uiPage(app)
  help = ui.getByRole('dialog', { name: 'Yardım' })
  settings = ui.getByRole('dialog', { name: 'Ayarlar' })
  await typeAddress(ui, `${site.origin}/`)
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/`)
})

test.afterAll(async () => {
  await app.close()
  await site.close()
})

test.afterEach(async () => {
  // Leave no panel open for the next test.
  for (const panel of [help, settings]) {
    if (await panel.isVisible()) await panel.press('Escape')
  }
})

async function openHelpFromSettings(): Promise<void> {
  await ui.getByRole('button', { name: 'Ayarlar', exact: true }).click()
  await settings.getByRole('button', { name: 'Yardım' }).click()
  await expect(help).toBeVisible()
}

test('help opens from the settings, shows topics, and Esc brings the page back', async () => {
  await openHelpFromSettings()
  await expect(settings).toBeHidden()
  // The page is hidden while a panel covers it.
  await expect.poll(() => visibleSiteViews(app)).toBe(0)

  const topics = help.getByRole('navigation', { name: 'Yardım konuları' }).getByRole('button')
  await expect(topics).toHaveCount(HELP_TOPICS.length)
  await topics.filter({ hasText: 'Klavye kısayolları' }).click()
  await expect(help.getByRole('article')).toContainText('Ctrl+Shift+T')
  await expect(help.getByRole('article')).toContainText('Kapatılan sekmeyi geri aç')

  await help.press('Escape')
  await expect(help).toBeHidden()
  await expect.poll(() => visibleSiteViews(app)).toBe(1)
})

test('F1 opens help from a web page and from the toolbar', async () => {
  await sendInput(app, `${site.origin}/`, keyPress('F1', []))
  await expect(help).toBeVisible()
  await help.press('Escape')
  await expect(help).toBeHidden()

  await ui.getByLabel('Adres çubuğu').click()
  await ui.keyboard.press('Escape')
  await sendInput(app, 'app://ui/', keyPress('F1', []))
  await expect(help).toBeVisible()
})

test('search narrows the topics; no match says so', async () => {
  await openHelpFromSettings()
  const topics = help.getByRole('navigation', { name: 'Yardım konuları' }).getByRole('button')
  await help.getByLabel('Yardımda ara').fill('pop-up')
  await expect(topics).toHaveCount(1)
  await expect(help.getByRole('article')).toContainText('Açılır pencere (pop-up) engellendiğinde')

  await help.getByLabel('Yardımda ara').fill('zzzqqq')
  await expect(topics).toHaveCount(0)
  await expect(help.getByRole('article')).toContainText('bir konu bulunamadı')
})

test('every "open this setting" link opens the settings at that section', async () => {
  test.setTimeout(120_000)
  for (const topic of HELP_TOPICS) {
    for (const recipe of topic.recipes) {
      if (!recipe.setting) continue
      const title = settingsSectionTitle(recipe.setting)
      await openHelpFromSettings()
      await help
        .getByRole('navigation', { name: 'Yardım konuları' })
        .getByRole('button', { name: topic.title, exact: true })
        .click()
      await help
        .getByRole('region', { name: recipe.heading, exact: true })
        .getByRole('button', { name: `Bu ayarı aç: ${title} →` })
        .click()

      await expect(help).toBeHidden()
      await expect(settings).toBeVisible()
      const section = settings.locator(`#${settingsSectionDomId(recipe.setting)}`)
      await expect(section).toHaveAttribute('aria-label', title)
      await expect(section).toBeInViewport()
      // Marked so the eye finds it.
      await expect(section).toHaveAttribute('data-marked', 'true')
      await settings.press('Escape')
      await expect(settings).toBeHidden()
    }
  }
})

test('opening the settings with their own button marks nothing', async () => {
  await openHelpFromSettings()
  await help
    .getByRole('navigation', { name: 'Yardım konuları' })
    .getByRole('button', { name: 'İndirmeler', exact: true })
    .click()
  await help.getByRole('button', { name: 'Bu ayarı aç: İndirmeler →' }).first().click()
  await expect(settings.locator('#settings-downloads')).toHaveAttribute('data-marked', 'true')
  await settings.press('Escape')

  await ui.getByRole('button', { name: 'Ayarlar', exact: true }).click()
  await expect(settings).toBeVisible()
  await expect(settings.locator('[data-marked="true"]')).toHaveCount(0)
})
