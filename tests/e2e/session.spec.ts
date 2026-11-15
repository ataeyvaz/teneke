// Session restore: the tabs open when the browser closed come back at the
// next start, in order, with split view; only the active one loads at once.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { TabList } from '../../src/shared/ipc'
import { launchApp, startTestSite, tabUrl, typeAddress, uiPage, type TestSite } from './helpers'

let site: TestSite
let profile: string

test.beforeEach(async () => {
  site = await startTestSite()
  profile = mkdtempSync(join(tmpdir(), 'teneke-session-'))
})

test.afterEach(async () => {
  await site.close()
  // Windows may hold the profile's files a moment after the app exited.
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  } catch (error) {
    console.warn(`Could not remove test profile ${profile}:`, error)
  }
})

async function start(): Promise<{ app: ElectronApplication; ui: Page }> {
  const app = await launchApp({ profile })
  const ui = await uiPage(app)
  await ui.evaluate(() => {
    window.teneke.onTabList((list) => {
      window.__tabList = list
    })
  })
  return { app, ui }
}

const list = (ui: Page): Promise<TabList | undefined> => ui.evaluate(() => window.__tabList)
/** Address of the active tab, from the tab list (several pages are open). */
const activeUrl = async (ui: Page): Promise<string | undefined> => {
  const tabs = await list(ui)
  return tabs?.tabs.find((tab) => tab.id === tabs.activeId)?.url
}
const inSplit = async (ui: Page): Promise<boolean> => Boolean((await list(ui))?.split)
const openPages = (app: ElectronApplication): Promise<string[]> =>
  app.evaluate(({ webContents }) =>
    webContents
      .getAllWebContents()
      .map((w) => w.getURL())
      .filter((url) => url.startsWith('http'))
  )

test('tabs, their order, back/forward and split view come back; only the shown tabs load', async () => {
  const first = await start()
  await typeAddress(first.ui, `${site.origin}/`)
  await expect.poll(() => tabUrl(first.app)).toBe(`${site.origin}/`)
  await typeAddress(first.ui, `${site.origin}/second`)
  await expect.poll(() => tabUrl(first.app)).toBe(`${site.origin}/second`)
  await first.ui.evaluate(() => window.teneke.newTab())
  await typeAddress(first.ui, `${site.origin}/tall`)
  await expect
    .poll(async () => (await list(first.ui))?.tabs.map((tab) => tab.url))
    .toEqual([`${site.origin}/second`, `${site.origin}/tall`])
  await first.ui.evaluate(() => window.teneke.newTab())
  await typeAddress(first.ui, `${site.origin}/english`)
  await expect
    .poll(async () => (await list(first.ui))?.tabs.map((tab) => tab.url))
    .toEqual([`${site.origin}/second`, `${site.origin}/tall`, `${site.origin}/english`])
  // The second tab is the active one when the browser closes.
  const ids = (await list(first.ui))?.tabs.map((tab) => tab.id) ?? []
  await first.ui.evaluate((id) => window.teneke.activateTab(id), ids[1] ?? 0)
  await expect.poll(async () => (await list(first.ui))?.activeId).toBe(ids[1])
  await first.app.close()

  const second = await start()
  try {
    await expect
      .poll(async () => (await list(second.ui))?.tabs.map((tab) => tab.url))
      .toEqual([`${site.origin}/second`, `${site.origin}/tall`, `${site.origin}/english`])
    const restored = await list(second.ui)
    // The active tab is the same one, loaded; the others wait asleep.
    expect(restored?.tabs[1]?.id).toBe(restored?.activeId)
    expect(restored?.tabs.map((tab) => tab.asleep)).toEqual([true, false, true])
    await expect.poll(() => openPages(second.app)).toEqual([`${site.origin}/tall`])

    // The first tab kept its back/forward list.
    await second.ui.evaluate((id) => window.teneke.activateTab(id), restored?.tabs[0]?.id ?? 0)
    await expect.poll(() => activeUrl(second.ui)).toBe(`${site.origin}/second`)
    await expect.poll(() => openPages(second.app)).toContain(`${site.origin}/second`)
    await second.ui.evaluate(() => window.teneke.back())
    await expect.poll(() => activeUrl(second.ui)).toBe(`${site.origin}/`)
  } finally {
    await second.app.close()
  }
})

test('split view comes back; turning the setting off starts fresh next time', async () => {
  const first = await start()
  await typeAddress(first.ui, `${site.origin}/second`)
  await expect.poll(() => tabUrl(first.app)).toBe(`${site.origin}/second`)
  await first.ui.evaluate(() => window.teneke.newTab())
  await typeAddress(first.ui, `${site.origin}/tall`)
  await expect.poll(async () => (await list(first.ui))?.tabs.length).toBe(2)
  await first.ui.evaluate(() => window.teneke.toggleSplit())
  await expect.poll(() => inSplit(first.ui)).toBe(true)
  await first.app.close()

  const second = await start()
  await expect.poll(() => inSplit(second.ui)).toBe(true)
  const restored = await list(second.ui)
  expect(restored?.tabs.map((tab) => tab.url)).toEqual([
    `${site.origin}/second`,
    `${site.origin}/tall`
  ])
  // Both panes are on screen, so both load.
  await expect
    .poll(async () => (await openPages(second.app)).sort())
    .toEqual([`${site.origin}/second`, `${site.origin}/tall`])

  expect(await second.ui.evaluate(() => window.teneke.setSetting('restoreSession', false))).toBe(
    true
  )
  await second.app.close()

  const third = await start()
  try {
    await expect.poll(async () => (await list(third.ui))?.tabs.length).toBe(1)
    expect((await list(third.ui))?.tabs[0]?.startPage).toBe(true)
  } finally {
    await third.app.close()
  }
})
