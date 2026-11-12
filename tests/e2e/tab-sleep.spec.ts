import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { TabSummary } from '../../src/shared/ipc'
import {
  contentPage,
  launchApp,
  realClick,
  sendInput,
  startTestSite,
  typeAddress,
  uiPage,
  type TestSite
} from './helpers'

let site: TestSite
let app: ElectronApplication
let ui: Page

// Tabs fall asleep after 1.5 s in the background (instead of 30 minutes).
test.beforeEach(async () => {
  site = await startTestSite()
  app = await launchApp({ env: { TENEKE_E2E_TAB_SLEEP_MS: '1500' } })
  ui = await uiPage(app)
  await ui.evaluate(() => {
    window.teneke.onTabList((list) => {
      window.__tabList = list
    })
  })
  expect(
    await ui.evaluate((home) => window.teneke.setSetting('homepage', home), `${site.origin}/`)
  ).toBe(true)
})

test.afterEach(async () => {
  await app.close().catch(() => undefined)
  await site.close()
})

const tabs = async (): Promise<TabSummary[]> =>
  (await ui.evaluate(() => window.__tabList))?.tabs ?? []

/** Whether a live page (web contents) exists at this exact address. */
const pageOpenAt = (url: string): Promise<boolean> =>
  app.evaluate(
    ({ webContents }, url) => webContents.getAllWebContents().some((w) => w.getURL() === url),
    url
  )

test('a background tab sleeps (its page is closed) and wakes with its history', async () => {
  await typeAddress(ui, `${site.origin}/`)
  await expect.poll(() => pageOpenAt(`${site.origin}/`)).toBe(true)
  await typeAddress(ui, `${site.origin}/second`)
  await expect.poll(() => pageOpenAt(`${site.origin}/second`)).toBe(true)
  const [first] = await tabs()
  if (!first) throw new Error('no tab')

  await ui.evaluate(() => window.teneke.newTab())
  await expect.poll(async () => (await tabs()).length).toBe(2)

  // Asleep: still in the strip with its title, but its page is gone.
  await expect
    .poll(async () => (await tabs()).find((t) => t.id === first.id)?.asleep, { timeout: 10_000 })
    .toBe(true)
  const asleep = (await tabs()).find((t) => t.id === first.id)
  expect(asleep?.title).toBe('Second Page')
  expect(asleep?.url).toBe(`${site.origin}/second`)
  expect(await pageOpenAt(`${site.origin}/second`)).toBe(false)
  await expect(ui.locator('[data-asleep="true"]')).toHaveCount(1)

  // Opening it brings the page back, with its back/forward history.
  await ui.evaluate((id) => window.teneke.activateTab(id), first.id)
  await expect.poll(() => pageOpenAt(`${site.origin}/second`)).toBe(true)
  await expect.poll(async () => (await tabs()).find((t) => t.id === first.id)?.asleep).toBe(false)
  await ui.evaluate(() => window.teneke.back())
  await expect.poll(() => pageOpenAt(`${site.origin}/`)).toBe(true)
})

test('a tab the user typed into never sleeps; the setting can turn sleeping off', async () => {
  await typeAddress(ui, `${site.origin}/form`)
  const page = await contentPage(app)
  await expect.poll(() => page.url()).toBe(`${site.origin}/form`)
  await realClick(app, page, '#field')
  await sendInput(app, `${site.origin}/form`, [
    { type: 'keyDown', keyCode: 'A' },
    { type: 'char', keyCode: 'a' },
    { type: 'keyUp', keyCode: 'A' }
  ])
  await expect.poll(() => page.locator('#field').inputValue()).toBe('a')
  const [typed] = await tabs()
  if (!typed) throw new Error('no tab')

  // Turn sleeping off for the second tab's check below, after this one.
  await ui.evaluate(() => window.teneke.newTab())
  await expect.poll(async () => (await tabs()).length).toBe(2)
  await page.waitForTimeout(4000)
  expect((await tabs()).find((t) => t.id === typed.id)?.asleep).toBe(false)
  expect(await pageOpenAt(`${site.origin}/form`)).toBe(true)

  // "Never": a plain background tab stays awake too.
  expect(await ui.evaluate(() => window.teneke.setSetting('tabSleepMinutes', 0))).toBe(true)
  await typeAddress(ui, `${site.origin}/second`)
  await ui.evaluate(() => window.teneke.newTab())
  await page.waitForTimeout(4000)
  expect((await tabs()).every((t) => !t.asleep)).toBe(true)
})
