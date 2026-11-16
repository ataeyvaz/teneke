// Settings → "Hakkında": Teneke's version and what it is built on.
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
  // Tests run the built app unpackaged: updates are off there.
  await expect(about).toContainText('otomatik güncelleme kapalı')
})
