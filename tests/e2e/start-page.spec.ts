import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { launchApp, startTestSite, tabUrl, uiPage, type TestSite } from './helpers'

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

const startPage = (): ReturnType<Page['getByRole']> =>
  ui.getByRole('main', { name: 'Başlangıç sayfası' })
const pinnedSection = (): ReturnType<Page['getByRole']> =>
  startPage().getByRole('region', { name: 'Sık kullanılanlar' })

/** Website views on screen (the start page is drawn by the UI, not by a view). */
function visibleSiteViews(): Promise<number> {
  return app.evaluate(({ BaseWindow, WebContentsView }) => {
    const win = BaseWindow.getAllWindows()[0]
    if (!win) return -1
    return win.contentView.children.filter(
      (view) =>
        view instanceof WebContentsView &&
        view.getVisible() &&
        !view.webContents.getURL().startsWith('app://')
    ).length
  })
}

test('a new tab shows the start page; a tile opens the site; Back returns to it', async () => {
  await expect(startPage()).toBeVisible()
  await expect(ui.getByRole('tab', { selected: true })).toContainText('Yeni sekme')
  await expect(ui.getByLabel('Adres çubuğu')).toHaveValue('')
  // Default favourites: eight approved sites.
  await expect(pinnedSection().getByRole('listitem')).toHaveCount(8)
  await expect(pinnedSection().getByRole('button', { name: 'YouTube' })).toBeVisible()
  expect(await visibleSiteViews()).toBe(0)

  // A site of the user's own ("host/second" is typed like an address).
  await startPage().getByLabel('Site adı').fill('Test sitesi')
  await startPage()
    .getByLabel('Site adresi')
    .fill(`${new URL(site.origin).host}/second`)
  await startPage().getByRole('button', { name: 'Ekle' }).click()
  const custom = startPage().getByRole('region', { name: 'Eklediğim siteler' })
  await expect(custom.getByRole('button', { name: 'Test sitesi' })).toBeVisible()

  await custom.getByRole('button', { name: 'Test sitesi' }).click()
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/second`)
  await expect(startPage()).toBeHidden()
  await expect.poll(visibleSiteViews).toBe(1)
  await expect(ui.getByRole('tab', { selected: true })).toContainText('Second Page')

  await ui.getByLabel('Geri').click()
  await expect(startPage()).toBeVisible()
  await expect.poll(visibleSiteViews).toBe(0)

  // Ctrl+T equivalent: another start page, address bar ready for typing.
  await ui.evaluate(() => window.teneke.newTab())
  await expect(ui.getByRole('tab')).toHaveCount(2)
  await expect(startPage()).toBeVisible()
  await expect(ui.getByLabel('Adres çubuğu')).toBeFocused()
})

test('pin and unpin from the right-click menu; hide, fold and bring back a category', async () => {
  await expect(startPage()).toBeVisible()
  const games = startPage().getByRole('region', { name: 'Oyun' })

  // Favourites are full (8): pinning is offered, but disabled.
  await games.getByRole('button', { name: 'Lichess' }).click({ button: 'right' })
  await expect(ui.getByRole('menuitem', { name: /Sık kullanılanlar dolu/ })).toBeDisabled()
  await ui.keyboard.press('Escape')
  await expect(ui.getByRole('menu')).toBeHidden()

  await pinnedSection().getByRole('button', { name: 'YouTube' }).click({ button: 'right' })
  await ui.getByRole('menuitem', { name: 'Sık kullanılanlardan kaldır' }).click()
  await expect(pinnedSection().getByRole('button', { name: 'YouTube' })).toBeHidden()

  await games.getByRole('button', { name: 'Lichess' }).click({ button: 'right' })
  await ui.getByRole('menuitem', { name: 'Sık kullanılanlara sabitle' }).click()
  await expect(pinnedSection().getByRole('button', { name: 'Lichess' })).toBeVisible()
  const stored = await ui.evaluate(() => window.teneke.getSettings().then((s) => s.startPage))
  expect(stored.pinned).toContain('https://lichess.org/')
  expect(stored.pinned).not.toContain('https://www.youtube.com/')

  // Fold / unfold with a click.
  const gamesHeader = games.getByRole('button', { name: /Oyun/ })
  await gamesHeader.click()
  await expect(gamesHeader).toHaveAttribute('aria-expanded', 'false')
  await expect(games.getByRole('button', { name: 'Lichess' })).toBeHidden()
  await gamesHeader.click()
  await expect(games.getByRole('button', { name: 'Lichess' })).toBeVisible()

  // Hide with the right-click menu, bring back from the bottom of the page.
  await gamesHeader.click({ button: 'right' })
  await ui.getByRole('menuitem', { name: 'Kategoriyi gizle' }).click()
  await expect(games).toBeHidden()
  await startPage()
    .getByRole('region', { name: 'Gizlenen kategoriler' })
    .getByRole('button', { name: /Oyun/ })
    .click()
  await expect(games).toBeVisible()
})

test('start page values are checked by the main process', async () => {
  const results = await ui.evaluate(async () => {
    const set = window.teneke.setSetting as (key: unknown, value: unknown) => Promise<boolean>
    const base = (await window.teneke.getSettings()).startPage
    const site = (url: string): typeof base => ({
      ...base,
      customSites: [{ name: 'x', url }]
    })
    return Promise.all([
      set('startPage', site('javascript:alert(1)')),
      set('startPage', site('file:///C:/Windows/win.ini')),
      // A search is not an address.
      set('startPage', site('kedi mama')),
      set('startPage', { ...base, pinned: ['javascript:alert(1)'] }),
      set('startPage', {
        ...base,
        pinned: Array.from({ length: 9 }, (_, i) => `https://example${String(i)}.com/`)
      }),
      set('startPage', { ...base, hiddenCategories: ['<script>'] }),
      set('startPage', { ...base, customSites: [{ name: '', url: 'example.com' }] }),
      set('newTabPage', 'file:///C:/'),
      // Accepted: typed like an address, turned into one by main.
      set('startPage', site('example.com'))
    ])
  })
  expect(results).toEqual([false, false, false, false, false, false, false, false, true])
  const stored = await ui.evaluate(() => window.teneke.getSettings().then((s) => s.startPage))
  expect(stored.customSites).toEqual([{ name: 'x', url: 'https://example.com/' }])
})
