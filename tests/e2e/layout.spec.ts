import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import {
  SIDEBAR_COLLAPSED_WIDTH,
  SIDEBAR_WIDTH,
  TAB_STRIP_HEIGHT,
  TOOLBAR_HEIGHT
} from '../../src/shared/constants'
import type { LayoutSettings } from '../../src/shared/settings'
import { BOOKMARK_BAR_HEIGHT } from '../../src/shared/bookmarks'
import {
  launchApp,
  siteViewBounds,
  startTestSite,
  tabUrl,
  typeAddress,
  uiPage,
  visibleSiteViews,
  type TestSite
} from './helpers'

let app: ElectronApplication
let site: TestSite
let ui: Page

test.beforeEach(async () => {
  site = await startTestSite()
  app = await launchApp()
  ui = await uiPage(app)
})

test.afterEach(async () => {
  await app.close()
  await site.close()
})

function setLayout(layout: LayoutSettings): Promise<boolean> {
  return ui.evaluate((value) => window.teneke.setSetting('layout', value), layout)
}

function windowSize(): Promise<{ width: number; height: number }> {
  return app.evaluate(({ BaseWindow }) => {
    const bounds = BaseWindow.getAllWindows()[0]?.getContentBounds()
    return { width: bounds?.width ?? 0, height: bounds?.height ?? 0 }
  })
}

test('the page area follows the address bar and tab places (all four layouts)', async () => {
  await typeAddress(ui, `${site.origin}/`)
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/`)
  const address = ui.getByLabel('Adres çubuğu')

  const cases: [LayoutSettings, (w: number, h: number) => object][] = [
    [
      { addressBar: 'top', tabs: 'top', sidebarCollapsed: false },
      (w, h) => ({ x: 0, y: TAB_STRIP_HEIGHT + TOOLBAR_HEIGHT, width: w, height: h - 84 })
    ],
    [
      { addressBar: 'bottom', tabs: 'top', sidebarCollapsed: false },
      (w, h) => ({ x: 0, y: TAB_STRIP_HEIGHT, width: w, height: h - 84 })
    ],
    [
      { addressBar: 'top', tabs: 'left', sidebarCollapsed: false },
      (w, h) => ({ x: SIDEBAR_WIDTH, y: TOOLBAR_HEIGHT, width: w - SIDEBAR_WIDTH, height: h - 48 })
    ],
    [
      { addressBar: 'bottom', tabs: 'left', sidebarCollapsed: true },
      (w, h) => ({
        x: SIDEBAR_COLLAPSED_WIDTH,
        y: 0,
        width: w - SIDEBAR_COLLAPSED_WIDTH,
        height: h - 48
      })
    ]
  ]
  for (const [layout, expected] of cases) {
    expect(await setLayout(layout)).toBe(true)
    const { width, height } = await windowSize()
    await expect.poll(() => siteViewBounds(app)).toEqual(expected(width, height))
    expect(await visibleSiteViews(app)).toBe(1)

    // The UI's own bars sit where the page is not.
    const page = await siteViewBounds(app)
    const bar = await address.boundingBox()
    if (!page || !bar) throw new Error('missing page or address bar')
    if (layout.addressBar === 'bottom') expect(bar.y).toBeGreaterThanOrEqual(page.y + page.height)
    else expect(bar.y + bar.height).toBeLessThanOrEqual(page.y)
    const tabs = ui.getByRole('tablist', { name: 'Sekmeler' })
    await expect(tabs).toHaveAttribute(
      'aria-orientation',
      layout.tabs === 'left' ? 'vertical' : 'horizontal'
    )
  }
})

test('left tabs: narrowing shows icons only and gives the page the room', async () => {
  await typeAddress(ui, `${site.origin}/`)
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/`)
  await setLayout({ addressBar: 'top', tabs: 'left', sidebarCollapsed: false })
  const activeTab = ui.getByRole('tab', { selected: true })
  await expect(activeTab).toContainText('Teneke Test Page')
  await expect.poll(async () => (await siteViewBounds(app))?.x).toBe(SIDEBAR_WIDTH)

  await ui.getByRole('button', { name: 'Sekme listesini daralt' }).click()
  await expect.poll(async () => (await siteViewBounds(app))?.x).toBe(SIDEBAR_COLLAPSED_WIDTH)
  await expect(activeTab).not.toContainText('Teneke Test Page')
  // The name is still there as a tooltip.
  await expect(activeTab).toHaveAttribute('title', /Teneke Test Page/)
  const stored = await ui.evaluate(() => window.teneke.getSettings().then((s) => s.layout))
  expect(stored.sidebarCollapsed).toBe(true)

  await ui.getByRole('button', { name: 'Sekme listesini genişlet' }).click()
  await expect.poll(async () => (await siteViewBounds(app))?.x).toBe(SIDEBAR_WIDTH)

  // The "+" in the list opens a new tab; clicking a tab switches to it.
  await ui.getByRole('button', { name: 'Yeni sekme' }).click()
  await expect(ui.getByRole('tab')).toHaveCount(2)
  await ui.getByRole('tab', { name: /Teneke Test Page/ }).click()
  await expect(ui.getByRole('tab', { selected: true })).toContainText('Teneke Test Page')
})

test('settings panel switches the layout; split view shows the start page in its pane', async () => {
  await ui.getByRole('button', { name: 'Ayarlar' }).click()
  const panel = ui.getByRole('dialog', { name: 'Ayarlar' })
  await panel
    .getByRole('radiogroup', { name: 'Adres çubuğunun yeri' })
    .getByRole('radio', { name: 'Altta' })
    .click()
  await expect
    .poll(() => ui.evaluate(() => window.teneke.getSettings().then((s) => s.layout.addressBar)))
    .toBe('bottom')
  // The panel itself sits in the page area, above the moved toolbar.
  const bar = await ui.getByLabel('Adres çubuğu', { exact: true }).boundingBox()
  const panelBox = await panel.boundingBox()
  expect(bar && panelBox && bar.y >= panelBox.y + panelBox.height).toBe(true)
  await ui.keyboard.press('Escape')

  // A website on the left, a new tab (start page) on the right.
  await typeAddress(ui, `${site.origin}/`)
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/`)
  await ui.evaluate(() => window.teneke.newTab())
  await ui.evaluate(() => window.teneke.toggleSplit())
  const startPage = ui.getByRole('main', { name: 'Başlangıç sayfası' })
  await expect(startPage).toBeVisible()
  await expect.poll(() => visibleSiteViews(app)).toBe(1)

  // The start page fills the right pane (the site's view is the left one),
  // under the bookmark bar shown on new tabs.
  const panes = await app.evaluate(({ BaseWindow, WebContentsView }) => {
    const win = BaseWindow.getAllWindows()[0]
    return (win?.contentView.children ?? [])
      .filter(
        (view) => view instanceof WebContentsView && !view.webContents.getURL().startsWith('app://')
      )
      .map((view) => ({ ...view.getBounds(), visible: view.getVisible() }))
  })
  const hiddenPane = panes.find((pane) => !pane.visible)
  const shownPane = panes.find((pane) => pane.visible)
  const box = await startPage.boundingBox()
  expect(hiddenPane && box && [box.x, box.y, box.width, box.height]).toEqual(
    hiddenPane && [
      hiddenPane.x,
      hiddenPane.y + BOOKMARK_BAR_HEIGHT,
      hiddenPane.width,
      hiddenPane.height - BOOKMARK_BAR_HEIGHT
    ]
  )
  expect(shownPane && hiddenPane && shownPane.x < hiddenPane.x).toBe(true)

  // Clicking the start page pane keeps the focus in the browser UI (typing works).
  await startPage.getByLabel('Site adı').fill('Deneme')
  await expect(startPage.getByLabel('Site adı')).toHaveValue('Deneme')
})
