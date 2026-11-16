// AI assistant: the "Claude" button opens claude.ai next to the active tab
// (offline here: claude.ai points at a closed local port) and closes it again.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { TabList } from '../../src/shared/ipc'
import { launchApp, startTestSite, tabUrl, typeAddress, uiPage, type TestSite } from './helpers'

let app: ElectronApplication
let site: TestSite
let ui: Page

declare global {
  interface Window {
    __assistantList?: TabList
  }
}

test.beforeEach(async () => {
  site = await startTestSite()
  app = await launchApp({ args: ['--host-resolver-rules=MAP claude.ai 127.0.0.1:9'] })
  ui = await uiPage(app)
  await ui.evaluate(() => {
    window.teneke.onTabList((list) => {
      window.__assistantList = list
    })
  })
})

test.afterEach(async () => {
  await app.close().catch(() => undefined)
  await site.close()
})

const list = (): Promise<TabList | undefined> => ui.evaluate(() => window.__assistantList)

test('the Claude button opens claude.ai beside the page, closes it, and reuses its tab', async () => {
  await typeAddress(ui, `${site.origin}/`)
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/`)
  const button = ui.getByRole('button', { name: 'Claude', exact: true })

  await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  const opened = await list()
  expect(opened?.split?.assistant).toBe(true)
  const assistantTab = opened?.tabs.find((tab) => tab.id === opened.split?.rightId)
  expect(assistantTab?.url).toMatch(/^https:\/\/claude\.ai\/new/)
  // The page stays the active tab (the toolbar keeps showing it).
  expect(opened?.activeId).toBe(opened?.split?.leftId)
  expect(opened?.tabs).toHaveLength(2)

  // Closing the pane keeps the claude.ai tab ...
  await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(async () => (await list())?.split ?? null).toBeNull()
  expect((await list())?.tabs).toHaveLength(2)

  // ... and opening again uses it instead of a new one.
  await button.click()
  await expect.poll(async () => (await list())?.split?.rightId).toBe(assistantTab?.id)
  expect((await list())?.tabs).toHaveLength(2)
})
