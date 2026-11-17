// Settings → "Hakkında" and Help → "Hakkında": Teneke's version, maker and what it is built on.
import { readFileSync } from 'node:fs'
import { expect, test, type ElectronApplication } from '@playwright/test'
import { launchApp, uiPage } from './helpers'

let app: ElectronApplication

test.afterEach(async () => {
  await app.close().catch(() => undefined)
})

test('settings show the version, Chromium and Electron', async () => {
  app = await launchApp()
  const ui = await uiPage(app)
  const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }
  const chromium = await app.evaluate(() => process.versions.chrome)

  await ui.getByRole('button', { name: 'Ayarlar' }).click()
  const about = ui.getByRole('region', { name: 'Hakkında' })
  await about.scrollIntoViewIfNeeded()
  await expect(about).toContainText(version)
  await expect(about).toContainText(chromium)
  await expect(about).toContainText('MIT')
  await expect(about).toContainText('Ata EYVAZ')
  // Tests run the built app unpackaged: updates are off there.
  await expect(about).toContainText('otomatik güncelleme kapalı')
})

test('help has an "Hakkında" page with the version and the maker', async () => {
  app = await launchApp()
  const ui = await uiPage(app)
  const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }
  await ui.getByRole('button', { name: 'Ayarlar', exact: true }).click()
  await ui.getByRole('dialog', { name: 'Ayarlar' }).getByRole('button', { name: 'Yardım' }).click()
  const help = ui.getByRole('dialog', { name: 'Yardım' })
  await help
    .getByRole('navigation', { name: 'Yardım konuları' })
    .getByRole('button', { name: 'Hakkında' })
    .click()
  const page = help.getByRole('article', { name: 'Hakkında' })
  await expect(page).toContainText(version)
  await expect(page).toContainText('Ata EYVAZ')
  await expect(page).toContainText('ataeyvaz@gmail.com')
  await expect(page).toContainText('MIT')
})
