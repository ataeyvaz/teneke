import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import {
  contentPage,
  launchApp,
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

let site: TestSite
let app: ElectronApplication
let ui: Page
let dir: string

// Offline: a tiny filter list instead of the downloaded ones; the "ad server"
// is a made-up name pointed at the local test site.
test.beforeEach(async () => {
  site = await startTestSite()
  dir = mkdtempSync(join(tmpdir(), 'teneke-filters-'))
  const list = join(dir, 'filters.txt')
  writeFileSync(list, '||ads.test-site.com^\n##.ad-banner\n')
  app = await launchApp({
    env: { TENEKE_E2E_FILTERS: list },
    args: ['--host-resolver-rules=MAP ads.test-site.com 127.0.0.1']
  })
  ui = await uiPage(app)
})

test.afterEach(async () => {
  await app.close().catch(() => undefined)
  await site.close()
  rmSync(dir, { recursive: true, force: true })
})

let visit = 0

/** Opens the ads page (a fresh address each time, so it really loads again). */
async function openAdsPage(): Promise<Page> {
  visit++
  const url = `${site.origin}/ads?visit=${String(visit)}`
  await typeAddress(ui, url)
  await expect.poll(() => tabUrl(app)).toBe(url)
  const page = await contentPage(app)
  await expect.poll(() => page.url()).toBe(url)
  await page.waitForLoadState('load')
  return page
}

const bannerShown = (page: Page): Promise<string> =>
  page.evaluate(() => getComputedStyle(document.querySelector('.ad-banner') as Element).display)

test('trackers are not loaded and ad elements are hidden; the page itself works', async () => {
  const page = await openAdsPage()
  await expect.poll(() => bannerShown(page)).toBe('none')
  expect(await page.evaluate(() => window.trackerRan)).toBeUndefined()
  await expect(page.locator('.content')).toBeVisible()
})

test('turning the blocker off for the site (or entirely) lets everything load', async () => {
  expect(
    await ui.evaluate(() =>
      window.teneke.setSetting('adBlocker', { enabled: true, allowedSites: ['127.0.0.1'] })
    )
  ).toBe(true)
  let page = await openAdsPage()
  await expect.poll(() => page.evaluate(() => window.trackerRan)).toBe(true)
  expect(await bannerShown(page)).toBe('block')

  // Back on for the site: blocked again.
  await ui.evaluate(() =>
    window.teneke.setSetting('adBlocker', { enabled: true, allowedSites: [] })
  )
  page = await openAdsPage()
  await expect.poll(() => bannerShown(page)).toBe('none')
  expect(await page.evaluate(() => window.trackerRan)).toBeUndefined()

  // Switched off entirely.
  await ui.evaluate(() =>
    window.teneke.setSetting('adBlocker', { enabled: false, allowedSites: [] })
  )
  page = await openAdsPage()
  await expect.poll(() => page.evaluate(() => window.trackerRan)).toBe(true)
})

test('the settings panel lists the excepted sites and can remove them', async () => {
  await ui.evaluate(() =>
    window.teneke.setSetting('adBlocker', { enabled: true, allowedSites: ['news.com'] })
  )
  await ui.getByRole('button', { name: 'Ayarlar' }).click()
  const list = ui.getByRole('list', { name: 'Engelleyicinin kapalı olduğu siteler' })
  await expect(list).toContainText('news.com')
  await list.getByRole('button', { name: 'news.com için engelleyiciyi yeniden aç' }).click()
  await expect(list).toBeHidden()
  expect((await ui.evaluate(() => window.teneke.getSettings())).adBlocker.allowedSites).toEqual([])
})
