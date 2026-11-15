// Deceptive / malicious site warning: listed sites are stopped before they
// load and a warning drawn by the browser takes their place. Offline: the
// lists come from the test environment, the "bad" names point at the local
// test site.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import {
  launchApp,
  pageAt,
  startTestSite,
  tabUrl,
  typeAddress,
  uiPage,
  type TestSite
} from './helpers'

declare global {
  interface Window {
    trackerRan?: boolean
  }
}

let app: ElectronApplication
let site: TestSite
let ui: Page
let port: string

test.beforeEach(async () => {
  site = await startTestSite()
  port = new URL(site.origin).port
  app = await launchApp({
    env: {
      TENEKE_E2E_THREATS: JSON.stringify({
        phishing: ['phish.test-site.com'],
        malware: ['ads.test-site.com']
      })
    },
    args: [
      '--host-resolver-rules=MAP phish.test-site.com 127.0.0.1, MAP ads.test-site.com 127.0.0.1'
    ]
  })
  ui = await uiPage(app)
  await typeAddress(ui, `${site.origin}/`)
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/`)
})

test.afterEach(async () => {
  await app.close()
  await site.close()
})

test('a listed site is stopped; the warning goes back to safety', async () => {
  const phish = `http://phish.test-site.com:${port}/second`
  await typeAddress(ui, phish)
  const warning = ui.getByRole('alert', { name: 'Sahte site uyarısı' })
  await expect(warning).toBeVisible()
  await expect(warning).toContainText('phish.test-site.com')
  // Nothing of the site was shown.
  expect(app.windows().some((page) => page.url() === phish)).toBe(false)

  await warning.getByRole('button', { name: 'Güvenli yere dön' }).click()
  await expect(warning).toBeHidden()
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/`)
})

test('"Riski anlıyorum" (under "Ayrıntılar") opens the site; it stays allowed', async () => {
  const phish = `http://phish.test-site.com:${port}/second`
  await typeAddress(ui, phish)
  const warning = ui.getByRole('alert', { name: 'Sahte site uyarısı' })
  await expect(warning).toBeVisible()
  // Hidden until "Ayrıntılar" is opened.
  const proceed = warning.getByRole('button', { name: 'Riski anlıyorum, siteye git' })
  await expect(proceed).toBeHidden()
  await warning.getByText('Ayrıntılar').click()
  await proceed.click()
  await expect(warning).toBeHidden()
  await pageAt(app, phish)

  await typeAddress(ui, `http://phish.test-site.com:${port}/tall`)
  await pageAt(app, `http://phish.test-site.com:${port}/tall`)
  await expect(ui.getByRole('alert', { name: 'Sahte site uyarısı' })).toBeHidden()
})

test('requests from inside a page to a malicious site are stopped silently', async () => {
  // The ads page loads a script from ads.test-site.com (listed as malware here).
  await typeAddress(ui, `${site.origin}/ads`)
  const page = await pageAt(app, `${site.origin}/ads`)
  await page.waitForLoadState('load')
  expect(await page.evaluate(() => window.trackerRan)).toBeUndefined()
  await expect(ui.getByRole('alert')).toBeHidden()

  // A whole page of that site gets the malware warning.
  await typeAddress(ui, `http://ads.test-site.com:${port}/`)
  await expect(ui.getByRole('alert', { name: 'Zararlı site uyarısı' })).toBeVisible()
})

test('turned off, nothing is checked; the UI cannot open a stopped page by itself', async () => {
  // No warning on screen: there is nothing to proceed to.
  expect(await ui.evaluate(() => window.teneke.proceedPastThreat())).toBe(false)

  expect(await ui.evaluate(() => window.teneke.setSetting('safeBrowsing', false))).toBe(true)
  const phish = `http://phish.test-site.com:${port}/second`
  await typeAddress(ui, phish)
  await pageAt(app, phish)
  await expect(ui.getByRole('alert')).toBeHidden()
})
