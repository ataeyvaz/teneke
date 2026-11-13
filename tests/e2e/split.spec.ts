import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { TabList } from '../../src/shared/ipc'
import {
  launchApp,
  pageAt,
  realClick,
  startTestSite,
  typeAddress,
  uiPage,
  type TestSite
} from './helpers'

let site: TestSite
let app: ElectronApplication
let ui: Page

test.beforeEach(async () => {
  site = await startTestSite()
  app = await launchApp()
  ui = await uiPage(app)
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

async function activeUrl(): Promise<string | undefined> {
  const list = await tabList()
  return list?.tabs.find((tab) => tab.id === list.activeId)?.url
}

interface Pane {
  url: string
  visible: boolean
  x: number
  width: number
}

/** Web content views of the window as the main process lays them out. */
function panes(): Promise<Pane[]> {
  return app.evaluate(({ BaseWindow }) => {
    const win = BaseWindow.getAllWindows()[0]
    if (!win) return []
    return win.contentView.children
      .filter((child): child is Electron.WebContentsView => 'webContents' in child)
      .filter((view) => !view.webContents.getURL().startsWith('app://'))
      .map((view) => ({
        url: view.webContents.getURL(),
        visible: view.getVisible(),
        x: view.getBounds().x,
        width: view.getBounds().width
      }))
  })
}

async function visiblePanes(): Promise<Pane[]> {
  return (await panes()).filter((pane) => pane.visible).sort((a, b) => a.x - b.x)
}

function windowWidth(): Promise<number> {
  return app.evaluate(
    ({ BaseWindow }) => BaseWindow.getAllWindows()[0]?.getContentBounds().width ?? 0
  )
}

const splitButton = (): ReturnType<Page['getByRole']> =>
  ui.getByRole('button', { name: 'Yan yana' })

test('two tabs side by side, 50/50; clicking a pane moves the toolbar to it', async () => {
  const first = `${site.origin}/`
  const second = `${site.origin}/second`
  await typeAddress(ui, first)
  await expect.poll(activeUrl).toBe(first)
  await ui.evaluate(() => window.teneke.newTab())
  await typeAddress(ui, second)
  await expect.poll(activeUrl).toBe(second)
  const firstId = (await tabList())?.tabs[0]?.id
  if (firstId === undefined) throw new Error('no first tab')
  await ui.evaluate((id) => window.teneke.activateTab(id), firstId)

  // "Yan yana": the active tab on the left, its neighbour on the right.
  await splitButton().click()
  await expect(splitButton()).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => (await visiblePanes()).map((p) => p.url)).toEqual([first, second])
  const [left, right] = await visiblePanes()
  const width = await windowWidth()
  expect(Math.abs((left?.width ?? 0) - (right?.width ?? 0))).toBeLessThanOrEqual(1)
  expect((left?.width ?? 0) + (right?.width ?? 0)).toBeGreaterThan(width - 16)
  await expect(ui.locator('[data-split="true"]')).toHaveCount(2)

  // Clicking into the right pane makes it the active tab.
  await realClick(app, await pageAt(app, second), 'h1')
  await expect.poll(activeUrl).toBe(second)
  await expect(ui.getByLabel('Adres çubuğu')).toHaveAttribute('title', second)

  // The address bar now drives the right pane only.
  await typeAddress(ui, `${site.origin}/opener`)
  await expect
    .poll(async () => (await visiblePanes()).map((p) => p.url))
    .toEqual([first, `${site.origin}/opener`])

  // Back to the left pane, then leave split view: only the active tab, full width.
  await realClick(app, await pageAt(app, first), 'h1')
  await expect.poll(activeUrl).toBe(first)
  await splitButton().click()
  await expect(splitButton()).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(async () => (await visiblePanes()).map((p) => p.url)).toEqual([first])
  expect((await visiblePanes())[0]?.width).toBe(width)
})

test('closing one side returns to a single tab showing the other side', async () => {
  await typeAddress(ui, `${site.origin}/`)
  await expect.poll(activeUrl).toBe(`${site.origin}/`)
  // Only one tab: "Yan yana" opens a new tab on the right, ready for an address.
  await splitButton().click()
  await expect.poll(async () => (await tabList())?.tabs.length).toBe(2)
  await expect(ui.getByLabel('Adres çubuğu')).toBeFocused()
  await typeAddress(ui, `${site.origin}/second`)
  await expect
    .poll(async () => (await visiblePanes()).map((p) => p.url))
    .toEqual([`${site.origin}/`, `${site.origin}/second`])

  const rightId = (await tabList())?.split?.rightId
  if (rightId === undefined) throw new Error('not in split view')
  await ui.evaluate((id) => window.teneke.closeTab(id), rightId)
  await expect.poll(async () => (await tabList())?.split ?? null).toBeNull()
  await expect
    .poll(async () => (await visiblePanes()).map((p) => p.url))
    .toEqual([`${site.origin}/`])
  await expect.poll(activeUrl).toBe(`${site.origin}/`)
})

test('switching to a tab outside the pair leaves split view', async () => {
  await typeAddress(ui, `${site.origin}/`)
  await expect.poll(activeUrl).toBe(`${site.origin}/`)
  await splitButton().click()
  await expect.poll(async () => (await tabList())?.split ?? null).not.toBeNull()
  await typeAddress(ui, `${site.origin}/second`)
  // A third tab: Ctrl+T equivalent opens it in front and ends the split.
  await ui.evaluate(() => window.teneke.newTab())
  await expect.poll(async () => (await tabList())?.split ?? null).toBeNull()
  // The new tab shows the start page (drawn by the UI): no website view shows.
  await expect(ui.getByRole('main', { name: 'Başlangıç sayfası' })).toBeVisible()
  await expect.poll(async () => (await visiblePanes()).length).toBe(0)
})

// Regression (owner report 2026-11-12, ss2.png): closing the window while in
// split view crashed the main process ("reading 'isDestroyed'") and showed an
// error dialog.
test('closing the window in split view quits without errors', async () => {
  const errors: string[] = []
  app.process().stderr?.on('data', (chunk: Buffer) => {
    const text = chunk.toString()
    if (/Uncaught|A JavaScript error occurred|isDestroyed|Object has been destroyed/i.test(text)) {
      errors.push(text)
    }
  })
  await typeAddress(ui, `${site.origin}/`)
  await expect.poll(activeUrl).toBe(`${site.origin}/`)
  await splitButton().click()
  await typeAddress(ui, `${site.origin}/second`)
  await expect.poll(async () => (await visiblePanes()).length).toBe(2)

  const exited = app.waitForEvent('close', { timeout: 10_000 })
  await app.evaluate(({ BaseWindow }) => {
    BaseWindow.getAllWindows()[0]?.close()
  })
  await exited
  expect(errors).toEqual([])
})

test('the tab menu IPC only accepts valid tab ids', async () => {
  const results = await ui.evaluate(async () => {
    const show = window.teneke.showTabMenu as (id: unknown) => Promise<void>
    const out: string[] = []
    for (const id of [0, -2, 'x', 1.5]) {
      out.push(
        await show(id).then(
          () => 'accepted',
          () => 'rejected'
        )
      )
    }
    return out
  })
  expect(results).toEqual(['rejected', 'rejected', 'rejected', 'rejected'])
})
