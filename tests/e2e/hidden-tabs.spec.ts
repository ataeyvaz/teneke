// Hidden tabs: out of the strip and out of Ctrl+Tab / Ctrl+1..9, back with
// Ctrl+Shift+H; they stay hidden across a restart.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { TabList } from '../../src/shared/ipc'
import {
  keyPress,
  launchApp,
  sendInput,
  startTestSite,
  typeAddress,
  uiPage,
  type TestSite
} from './helpers'

let site: TestSite
let profile: string
let app: ElectronApplication
let ui: Page

async function start(): Promise<void> {
  app = await launchApp({ profile })
  ui = await uiPage(app)
  await ui.evaluate(() => {
    window.teneke.onTabList((list) => {
      window.__tabList = list
    })
  })
}

test.beforeEach(async () => {
  site = await startTestSite()
  profile = mkdtempSync(join(tmpdir(), 'teneke-hidden-'))
  await start()
})

test.afterEach(async () => {
  await app.close().catch(() => undefined)
  await site.close()
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  } catch (error) {
    console.warn('Could not remove test profile:', error)
  }
})

const list = (): Promise<TabList | undefined> => ui.evaluate(() => window.__tabList)
const shown = async (): Promise<string[]> => (await list())?.tabs.map((tab) => tab.url) ?? []
const hidden = async (): Promise<string[]> => (await list())?.hidden.map((tab) => tab.url) ?? []
const activeUrl = async (): Promise<string | undefined> => {
  const tabs = await list()
  return tabs?.tabs.find((tab) => tab.id === tabs.activeId)?.url
}

/** Three tabs: /, /second, /tall (the last one active). */
async function threeTabs(): Promise<number[]> {
  await typeAddress(ui, `${site.origin}/`)
  for (const path of ['/second', '/tall']) {
    await ui.evaluate(() => window.teneke.newTab())
    await typeAddress(ui, `${site.origin}${path}`)
  }
  // New tabs are new pages for Playwright, which holds each one until it has
  // attached; under load that took over 5 s (2026-11-17: 1 of 5 repeats, the
  // stuck pages were always the new tabs, never the first). Not seen without
  // the test driver; if it shows in real use it is a bug, not slowness.
  await expect
    .poll(shown, { timeout: 15_000 })
    .toEqual([`${site.origin}/`, `${site.origin}/second`, `${site.origin}/tall`])
  return (await list())?.tabs.map((tab) => tab.id) ?? []
}

test('a hidden tab leaves the strip and Ctrl+Tab / Ctrl+N skip it', async () => {
  const [, second] = await threeTabs()
  expect(await ui.evaluate((id) => window.teneke.hideTab(id), second ?? 0)).toBe(true)
  await expect.poll(shown).toEqual([`${site.origin}/`, `${site.origin}/tall`])
  expect(await hidden()).toEqual([`${site.origin}/second`])
  await expect(ui.getByRole('tab')).toHaveCount(2)

  // Ctrl+Tab from the last tab goes round to the first, never to the hidden one.
  await sendInput(app, `${site.origin}/tall`, keyPress('Tab', ['control']))
  await expect.poll(activeUrl).toBe(`${site.origin}/`)
  await sendInput(app, `${site.origin}/`, keyPress('2', ['control']))
  await expect.poll(activeUrl).toBe(`${site.origin}/tall`)
  // The UI cannot switch to it either (ignored, like a closed tab).
  await ui.evaluate((id) => window.teneke.activateTab(id), second ?? 0)
  await expect.poll(activeUrl).toBe(`${site.origin}/tall`)
})

test('hiding the active tab shows a neighbour; the last visible tab cannot be hidden', async () => {
  const ids = await threeTabs()
  expect(await ui.evaluate((id) => window.teneke.hideTab(id), ids[2] ?? 0)).toBe(true)
  await expect.poll(activeUrl).toBe(`${site.origin}/second`)
  expect(await ui.evaluate((id) => window.teneke.hideTab(id), ids[1] ?? 0)).toBe(true)
  expect(await ui.evaluate((id) => window.teneke.hideTab(id), ids[0] ?? 0)).toBe(false)
  await expect.poll(shown).toEqual([`${site.origin}/`])
})

test('Ctrl+Shift+H lists hidden tabs; one or all come back', async () => {
  const ids = await threeTabs()
  await ui.evaluate((id) => window.teneke.hideTab(id), ids[0] ?? 0)
  await ui.evaluate((id) => window.teneke.hideTab(id), ids[1] ?? 0)
  await expect.poll(hidden).toHaveLength(2)

  await sendInput(app, `${site.origin}/tall`, keyPress('H', ['control', 'shift']))
  const panel = ui.getByRole('dialog', { name: 'Gizli sekmeler' })
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('listitem')).toHaveCount(2)
  await panel.getByRole('button', { name: 'Second Page göster' }).click()
  await expect(panel).toBeHidden()
  await expect.poll(activeUrl).toBe(`${site.origin}/second`)
  // It comes back in its place.
  await expect.poll(shown).toEqual([`${site.origin}/second`, `${site.origin}/tall`])

  await sendInput(app, `${site.origin}/second`, keyPress('H', ['control', 'shift']))
  await expect(panel.getByRole('listitem')).toHaveCount(1)
  await panel.getByRole('button', { name: 'Teneke Test Page kapat' }).click()
  await expect(panel.getByRole('listitem')).toHaveCount(0)
  await expect.poll(hidden).toEqual([])
})

test('hidden tabs stay hidden after a restart', async () => {
  const ids = await threeTabs()
  await ui.evaluate((id) => window.teneke.hideTab(id), ids[1] ?? 0)
  await expect.poll(hidden).toEqual([`${site.origin}/second`])
  await app.close()

  await start()
  await expect.poll(shown).toEqual([`${site.origin}/`, `${site.origin}/tall`])
  expect(await hidden()).toEqual([`${site.origin}/second`])
  expect(await activeUrl()).toBe(`${site.origin}/tall`)
  await ui.evaluate(() => window.teneke.showAllHiddenTabs())
  await expect
    .poll(shown)
    .toEqual([`${site.origin}/`, `${site.origin}/second`, `${site.origin}/tall`])
})
