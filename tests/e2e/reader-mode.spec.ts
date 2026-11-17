// Reader mode (owner request 2026-11-17): F9 shows the article in a plain
// view over the page and closes it again; pages without an article say so.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import {
  keyPress,
  launchApp,
  pageAt,
  sendInput,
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

async function open(path: string): Promise<Page> {
  const url = `${site.origin}${path}`
  await typeAddress(ui, url)
  await expect.poll(() => tabUrl(app)).toBe(url)
  return pageAt(app, url)
}

/** The reader view's word count, or null when it is closed. */
const reader = (page: Page): Promise<number | null> =>
  page.evaluate(() => {
    const host = document.getElementById('__teneke_reader')
    return host ? Number(host.dataset.words) : null
  })

test('F9 opens the article in reader mode and closes it again', async () => {
  const page = await open('/long-article')
  expect(await reader(page)).toBeNull()
  await sendInput(app, `${site.origin}/long-article`, keyPress('F9', []))
  await expect.poll(() => reader(page)).toBeGreaterThan(200)
  // The page under it does not scroll while it is open.
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('hidden')
  await sendInput(app, `${site.origin}/long-article`, keyPress('F9', []))
  await expect.poll(() => reader(page)).toBeNull()
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('')
})

test('a page without an article stays as it is', async () => {
  const page = await open('/second')
  await sendInput(app, `${site.origin}/second`, keyPress('F9', []))
  await new Promise((resolve) => setTimeout(resolve, 1000))
  expect(await reader(page)).toBeNull()
})
