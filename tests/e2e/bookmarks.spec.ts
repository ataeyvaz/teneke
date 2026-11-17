// Bookmarks: the star / Ctrl+D bookmarks the active page, the bar opens
// them, the bookmarks page (Ctrl+Shift+O) edits them.
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { BOOKMARK_BAR_HEIGHT } from '../../src/shared/bookmarks'
import { TAB_STRIP_HEIGHT, TOOLBAR_HEIGHT } from '../../src/shared/constants'
import {
  keyPress,
  launchApp,
  sendInput,
  siteViewBounds,
  startTestSite,
  tabUrl,
  typeAddress,
  uiPage,
  type TestSite
} from './helpers'

let app: ElectronApplication
let site: TestSite
let ui: Page
let bar: Locator

test.beforeEach(async () => {
  site = await startTestSite()
  app = await launchApp()
  ui = await uiPage(app)
  bar = ui.getByRole('navigation', { name: 'Yer imi çubuğu' })
})

test.afterEach(async () => {
  await app.close()
  await site.close()
})

async function visit(path: string): Promise<void> {
  await typeAddress(ui, `${site.origin}${path}`)
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}${path}`)
}

const stored = async (): Promise<string[]> =>
  (await ui.evaluate(() => window.teneke.bookmarksList())).map((entry) => entry.url)

test('the star and Ctrl+D bookmark the page; the bar shows on new tabs and opens them', async () => {
  // The start page shows the bar (on new tabs only, by default) with a hint.
  await expect(bar).toBeVisible()
  await expect(bar).toContainText('Ctrl+D')

  await visit('/second')
  await expect(bar).toBeHidden()
  await expect(ui.getByRole('button', { name: 'Yer imi ekle' })).toHaveAttribute(
    'aria-pressed',
    'false'
  )
  await ui.getByRole('button', { name: 'Yer imi ekle' }).click()
  await expect(ui.getByRole('button', { name: 'Yer iminden çıkar' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  await expect.poll(stored).toEqual([`${site.origin}/second`])

  // Ctrl+D from the page itself, on another page.
  await visit('/')
  await sendInput(app, `${site.origin}/`, keyPress('D', ['control']))
  await expect.poll(stored).toEqual([`${site.origin}/second`, `${site.origin}/`])

  // A new tab shows both in the bar; a click opens one there.
  await ui.evaluate(() => window.teneke.newTab())
  // Two bookmarks and the "»" menu of everything.
  await expect(bar.getByRole('button')).toHaveCount(3)
  await expect(bar.getByRole('button', { name: 'Tüm yer imleri' })).toBeVisible()
  await bar.getByRole('button', { name: 'Second Page' }).click()
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/second`)

  // Ctrl+D again removes the bookmark.
  await sendInput(app, `${site.origin}/second`, keyPress('D', ['control']))
  await expect.poll(stored).toEqual([`${site.origin}/`])
})

test('"Her zaman": the bar stays above every page and the page moves down for it', async () => {
  await visit('/second')
  await ui.getByRole('button', { name: 'Yer imi ekle' }).click()
  await expect.poll(stored).toHaveLength(1)
  const pageTop = async (): Promise<number> => (await siteViewBounds(app))?.y ?? -1
  expect(await pageTop()).toBe(TAB_STRIP_HEIGHT + TOOLBAR_HEIGHT)

  await sendInput(app, `${site.origin}/second`, keyPress('B', ['control', 'shift']))
  await expect(bar).toBeVisible()
  await expect.poll(pageTop).toBe(TAB_STRIP_HEIGHT + TOOLBAR_HEIGHT + BOOKMARK_BAR_HEIGHT)
  const box = await bar.boundingBox()
  expect(box?.y).toBe(TAB_STRIP_HEIGHT + TOOLBAR_HEIGHT)
  expect((await ui.evaluate(() => window.teneke.getSettings())).bookmarkBar).toBe('always')

  await sendInput(app, `${site.origin}/second`, keyPress('B', ['control', 'shift']))
  await expect(bar).toBeHidden()
  await expect.poll(pageTop).toBe(TAB_STRIP_HEIGHT + TOOLBAR_HEIGHT)
})

test('the bookmarks page renames, reorders, deletes and opens; suggestions list bookmarks first', async () => {
  await visit('/second')
  await ui.getByRole('button', { name: 'Yer imi ekle' }).click()
  await visit('/tall')
  await ui.getByRole('button', { name: 'Yer imi ekle' }).click()
  await expect.poll(stored).toHaveLength(2)

  await sendInput(app, `${site.origin}/tall`, keyPress('O', ['control', 'shift']))
  const panel = ui.getByRole('dialog', { name: 'Yer imleri' })
  await expect(panel).toBeVisible()
  const rows = panel.getByRole('list', { name: 'Yer imleri listesi' }).getByRole('listitem')
  await expect(rows).toHaveCount(2)

  await panel.getByRole('button', { name: 'Tall Page adını değiştir' }).click()
  await panel.getByLabel('Yer iminin yeni adı').fill('Uzun sayfa')
  await panel.getByRole('button', { name: 'Kaydet' }).click()
  await expect(rows.nth(1)).toContainText('Uzun sayfa')

  await panel.getByRole('button', { name: 'Uzun sayfa yukarı taşı' }).click()
  await expect(rows.first()).toContainText('Uzun sayfa')
  await expect.poll(stored).toEqual([`${site.origin}/tall`, `${site.origin}/second`])

  await panel.getByRole('button', { name: 'Second Page yer imini sil' }).click()
  await expect(rows).toHaveCount(1)
  await panel.press('Escape')

  // Typing the name suggests the bookmark first (star icon).
  const address = ui.getByLabel('Adres çubuğu')
  await address.click()
  await address.fill('uzun')
  const first = ui.getByRole('listbox', { name: 'Öneriler' }).getByRole('option').first()
  await expect(first).toContainText('Uzun sayfa')
  await address.press('Escape')
  await address.press('Escape')
})

test('the UI can only name bookmarks by id; the page bookmarked is the active tab', async () => {
  // On the start page there is nothing to bookmark.
  expect(await ui.evaluate(() => window.teneke.bookmarksToggle())).toBe(false)
  expect(await stored()).toEqual([])
  expect(await ui.evaluate(() => window.teneke.bookmarksOpen(9999, 'current'))).toBe(false)
  await expect(
    ui.evaluate(() => window.teneke.bookmarksOpen('file:///C:/' as never, 'current'))
  ).rejects.toThrow()
  await expect(ui.evaluate(() => window.teneke.bookmarksRename(1, ''))).rejects.toThrow()
})
