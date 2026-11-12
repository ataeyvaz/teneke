import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { TenekeApi } from '../../src/preload/index'
import type { TabList } from '../../src/shared/ipc'
import { launchApp, startTestSite, typeAddress, uiPage, type TestSite } from './helpers'

// Inside ui.evaluate() the code runs in the browser UI, where the preload
// exposes `window.teneke`.
declare global {
  interface Window {
    teneke: TenekeApi
    __tabList?: TabList
  }
}

let site: TestSite
let app: ElectronApplication
let ui: Page

test.beforeEach(async () => {
  site = await startTestSite()
  app = await launchApp()
  ui = await uiPage(app)
  // Record every tab list the main process pushes to the UI.
  await ui.evaluate(() => {
    window.teneke.onTabList((list) => {
      window.__tabList = list
    })
  })
})

test.afterEach(async () => {
  await app.close().catch(() => undefined)
  await site.close()
})

function tabList(): Promise<TabList | undefined> {
  return ui.evaluate(() => window.__tabList)
}

/** Addresses of the open tabs, in strip order. */
async function tabUrls(): Promise<string[]> {
  return (await tabList())?.tabs.map((tab) => tab.url) ?? []
}

async function activeUrl(): Promise<string | undefined> {
  const list = await tabList()
  return list?.tabs.find((tab) => tab.id === list.activeId)?.url
}

/** Opens a new tab and loads `path` of the local test site in it. */
async function openTestTab(path: string): Promise<void> {
  await ui.evaluate(() => window.teneke.newTab())
  await typeAddress(ui, `${site.origin}${path}`)
  await expect.poll(activeUrl).toBe(`${site.origin}${path}`)
}

test('opens, switches, moves, closes and reopens tabs', async () => {
  await typeAddress(ui, `${site.origin}/`)
  await expect.poll(activeUrl).toBe(`${site.origin}/`)
  await openTestTab('/second')
  await expect.poll(tabUrls).toEqual([`${site.origin}/`, `${site.origin}/second`])

  // Switch back to the first tab: the toolbar follows the active tab.
  const list = await tabList()
  const [first, second] = list?.tabs ?? []
  if (!first || !second) throw new Error('expected two tabs')
  await ui.evaluate((id) => window.teneke.activateTab(id), first.id)
  await expect.poll(activeUrl).toBe(`${site.origin}/`)
  await expect(ui.getByLabel('Adres çubuğu')).toHaveAttribute('title', `${site.origin}/`)
  await expect(ui.getByRole('tab', { selected: true })).toContainText('Teneke Test Page')

  // Drag the second tab to the front.
  await ui.evaluate((id) => window.teneke.moveTab(id, 0), second.id)
  await expect.poll(tabUrls).toEqual([`${site.origin}/second`, `${site.origin}/`])

  // Close the active (first-opened) tab; the remaining one becomes active.
  await ui.evaluate((id) => window.teneke.closeTab(id), first.id)
  await expect.poll(tabUrls).toEqual([`${site.origin}/second`])
  await expect.poll(activeUrl).toBe(`${site.origin}/second`)

  // Ctrl+Shift+T equivalent: the closed tab comes back with its address.
  await ui.evaluate(() => window.teneke.reopenClosedTab())
  await expect.poll(tabUrls).toEqual([`${site.origin}/second`, `${site.origin}/`])
  await expect.poll(activeUrl).toBe(`${site.origin}/`)
})

test('tab strip: "+" opens, click switches, drag reorders, ✕ and middle click close', async () => {
  const tabs = ui.getByRole('tab')
  await typeAddress(ui, `${site.origin}/`)
  await expect(tabs).toHaveCount(1)
  await expect(tabs.first()).toContainText('Teneke Test Page')

  // "+" opens a new tab and puts the cursor in the address bar.
  await ui.getByRole('button', { name: 'Yeni sekme' }).click()
  await expect(tabs).toHaveCount(2)
  await expect(ui.getByLabel('Adres çubuğu')).toBeFocused()
  await typeAddress(ui, `${site.origin}/second`)
  await expect(tabs.nth(1)).toContainText('Second Page')
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true')

  // Clicking the first tab switches to it.
  await tabs.first().click()
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true')
  await expect.poll(activeUrl).toBe(`${site.origin}/`)

  // Dragging the second tab onto the first moves it to the front.
  await tabs.nth(1).dragTo(tabs.first())
  await expect(tabs.first()).toContainText('Second Page')
  await expect.poll(tabUrls).toEqual([`${site.origin}/second`, `${site.origin}/`])

  // ✕ closes a tab; middle click closes another.
  await ui.getByRole('button', { name: 'Sekmeyi kapat: Second Page' }).click()
  await expect(tabs).toHaveCount(1)
  await ui.getByRole('button', { name: 'Yeni sekme' }).click()
  await expect(tabs).toHaveCount(2)
  await tabs.nth(1).click({ button: 'middle' })
  await expect(tabs).toHaveCount(1)
})

test('closing the last tab closes the window', async () => {
  await typeAddress(ui, `${site.origin}/`)
  await expect.poll(activeUrl).toBe(`${site.origin}/`)
  const list = await tabList()
  const only = list?.tabs[0]
  if (!only || list.tabs.length !== 1) throw new Error('expected one tab')

  const exited = app.waitForEvent('close', { timeout: 10_000 })
  await ui.evaluate((id) => window.teneke.closeTab(id), only.id)
  await exited
})

test('every new tab is as locked down as the first one', async () => {
  await openTestTab('/second')
  await openTestTab('/')
  const pages = app.windows().filter((page) => page.url().startsWith(site.origin))
  expect(pages.length).toBeGreaterThanOrEqual(2)
  for (const page of pages) {
    const globals = await page.evaluate(() => {
      const g = globalThis as Record<string, unknown>
      return {
        require: typeof g['require'],
        process: typeof g['process'],
        teneke: typeof g['teneke']
      }
    })
    expect(globals).toEqual({ require: 'undefined', process: 'undefined', teneke: 'undefined' })
  }
})

test('tab commands with invalid or unknown ids are rejected or ignored', async () => {
  const invalid = await ui.evaluate(async () => {
    const results: string[] = []
    const bad: unknown[] = [0, -1, 1.5, '1', null]
    for (const id of bad) {
      // Bypass the TypeScript signature on purpose, like a compromised UI would.
      const close = window.teneke.closeTab as (id: unknown) => Promise<void>
      results.push(
        await close(id).then(
          () => 'accepted',
          () => 'rejected'
        )
      )
    }
    return results
  })
  expect(invalid).toEqual(['rejected', 'rejected', 'rejected', 'rejected', 'rejected'])

  // A well-formed but unknown id is ignored, and nothing closes.
  await ui.evaluate(() => window.teneke.closeTab(999_999))
  const windows = await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length)
  expect(windows).toBe(1)
  expect((await tabList())?.tabs.length ?? 1).toBe(1)
})
