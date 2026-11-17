// Cookie banners (owner request 2026-11-17): "reject" is pressed by itself,
// "accept" never; buttons outside cookie banners are left alone.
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

let site: TestSite
let app: ElectronApplication
let ui: Page

test.beforeAll(async () => {
  site = await startTestSite()
  app = await launchApp()
  ui = await uiPage(app)
})

test.afterAll(async () => {
  await app.close().catch(() => undefined)
  await site.close()
})

async function choiceAt(path: string): Promise<() => Promise<string | null>> {
  const url = `${site.origin}${path}`
  await typeAddress(ui, url)
  await expect.poll(() => tabUrl(app)).toBe(url)
  const page = await pageAt(app, url)
  return () => page.evaluate(() => document.body.dataset.choice ?? null)
}

test('a known provider and a late Turkish banner are rejected', async () => {
  const known = await choiceAt('/cookie-known')
  await expect.poll(known).toBe('reject')
  const late = await choiceAt('/cookie-late')
  await expect.poll(late, { timeout: 8000 }).toBe('reject')
})

test('"accept" is never pressed; other "Reddet" buttons are left alone', async () => {
  for (const path of ['/cookie-accept-only', '/not-cookies']) {
    const choice = await choiceAt(path)
    // Past every retry (1.5 s and 4 s after loading).
    await new Promise((resolve) => setTimeout(resolve, 5000))
    expect(await choice(), path).toBeNull()
  }
})

test('the setting turns it off', async () => {
  await ui.evaluate(() => window.teneke.setSetting('cookieBanners', false))
  const known = await choiceAt('/cookie-known')
  await new Promise((resolve) => setTimeout(resolve, 2500))
  expect(await known()).toBeNull()
  await ui.evaluate(() => window.teneke.setSetting('cookieBanners', true))
})
