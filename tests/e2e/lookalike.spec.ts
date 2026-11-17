// Look-alike guard (owner request 2026-11-17): an address imitating a trusted
// site gets a red warning in the toolbar; "trust" silences it for that site.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { launchApp, startTestSite, tabUrl, typeAddress, uiPage, type TestSite } from './helpers'

let site: TestSite
let app: ElectronApplication
let ui: Page
let port: string

test.beforeEach(async () => {
  site = await startTestSite()
  port = new URL(site.origin).port
  app = await launchApp({
    args: [
      '--host-resolver-rules=MAP paypa1.com 127.0.0.1, MAP www.hepsiburada-kampanya.shop 127.0.0.1, MAP benim-bankam.test 127.0.0.1, MAP benim-bankarn.test 127.0.0.1'
    ]
  })
  ui = await uiPage(app)
  // The local test site answers on http only.
  await ui.evaluate(() => window.teneke.setSetting('httpsOnly', false))
})

test.afterEach(async () => {
  await app.close().catch(() => undefined)
  await site.close()
})

async function visit(host: string): Promise<void> {
  const url = `http://${host}:${port}/`
  await typeAddress(ui, url)
  await expect.poll(() => tabUrl(app)).toBe(url)
}

test('imitations of well-known sites are warned about; "trust" silences one site', async () => {
  const warning = ui.getByRole('alert', { name: 'Benzer site uyarısı' })

  await visit('127.0.0.1')
  await expect(warning).toHaveCount(0)

  await visit('paypa1.com')
  await expect(warning).toContainText('paypal.com')
  await expect(warning.getByTitle(/paypa1\.com/).first()).toBeAttached()

  await visit('www.hepsiburada-kampanya.shop')
  await expect(warning).toContainText('hepsiburada.com')

  await visit('paypa1.com')
  await warning.getByRole('button', { name: 'Bu siteye güveniyorum' }).click()
  await expect(warning).toHaveCount(0)
  expect((await ui.evaluate(() => window.teneke.getSettings())).lookalikeTrusted).toEqual([
    'paypa1.com'
  ])
  await visit('127.0.0.1')
  await visit('paypa1.com')
  await expect(warning).toHaveCount(0)
})

test('bookmarked sites are trusted too; the setting turns the guard off', async () => {
  const warning = ui.getByRole('alert', { name: 'Benzer site uyarısı' })
  await visit('benim-bankam.test')
  await expect(warning).toHaveCount(0)
  // Bookmarked: its imitations ("rn" for "m") are warned about.
  expect(await ui.evaluate(() => window.teneke.bookmarksToggle())).toBe(true)
  await visit('benim-bankarn.test')
  await expect(warning).toContainText('benim-bankam.test')
  // Switched off: no warnings at all.
  await ui.evaluate(() => window.teneke.setSetting('lookalikeGuard', false))
  await visit('paypa1.com')
  await expect(warning).toHaveCount(0)
})
