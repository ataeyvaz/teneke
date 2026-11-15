// Find in page (Ctrl+F) and zoom (Ctrl + / - / 0). Printing opens the
// operating system's dialog, which a test cannot drive; it is checked by hand.
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { TAB_STRIP_HEIGHT, TOOLBAR_HEIGHT } from '../../src/shared/constants'
import { FIND_BAR_HEIGHT } from '../../src/shared/page-tools'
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
let findBar: Locator

const TOP = TAB_STRIP_HEIGHT + TOOLBAR_HEIGHT

test.beforeEach(async () => {
  site = await startTestSite()
  app = await launchApp()
  ui = await uiPage(app)
  findBar = ui.getByRole('search', { name: 'Sayfada bul' })
  // The English test page has "the" several times.
  await typeAddress(ui, `${site.origin}/english`)
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/english`)
})

test.afterEach(async () => {
  await app.close()
  await site.close()
})

const pageTop = async (): Promise<number> => (await siteViewBounds(app))?.y ?? -1
const zoomOfPage = (): Promise<number> =>
  app.evaluate(({ webContents }) => {
    const page = webContents.getAllWebContents().find((w) => !w.getURL().startsWith('app://'))
    return Math.round((page?.getZoomFactor() ?? 0) * 100)
  })

test('Ctrl+F opens the find bar above the page; it counts and steps through matches', async () => {
  await sendInput(app, `${site.origin}/english`, keyPress('F', ['control']))
  await expect(findBar).toBeVisible()
  await expect.poll(pageTop).toBe(TOP + FIND_BAR_HEIGHT)
  const input = findBar.getByLabel('Sayfada aranacak metin')
  await expect(input).toBeFocused()

  await input.fill('the')
  const status = findBar.getByRole('status', { name: 'Bulunan' })
  await expect(status).toHaveText(/^1\/\d+$/)
  const total = Number((await status.innerText()).split('/')[1])
  expect(total).toBeGreaterThan(2)

  await input.press('Enter')
  await expect(status).toHaveText(`2/${String(total)}`)
  await input.press('Shift+Enter')
  await expect(status).toHaveText(`1/${String(total)}`)

  await input.fill('zzzqqq')
  await expect(status).toHaveText('Bulunamadı')

  await input.press('Escape')
  await expect(findBar).toBeHidden()
  await expect.poll(pageTop).toBe(TOP)
})

test('the find bar closes when another tab is shown', async () => {
  await sendInput(app, `${site.origin}/english`, keyPress('F', ['control']))
  await expect(findBar).toBeVisible()
  await ui.evaluate(() => window.teneke.newTab())
  await expect(findBar).toBeHidden()
  await expect.poll(async () => (await siteViewBounds(app)) !== null).toBe(true)
})

test('Ctrl + / Ctrl - zoom the page; the indicator shows the level and resets it', async () => {
  const indicator = ui.getByRole('button', { name: /^Yakınlaştırma %\d+, sıfırla$/ })
  await expect(indicator).toBeHidden()

  await sendInput(app, `${site.origin}/english`, [
    { type: 'keyDown', keyCode: '=', modifiers: ['control'] },
    { type: 'keyUp', keyCode: '=', modifiers: ['control'] }
  ])
  await expect.poll(zoomOfPage).toBe(110)
  await expect(indicator).toHaveText('%110')

  await sendInput(app, `${site.origin}/english`, keyPress('-', ['control']))
  await sendInput(app, `${site.origin}/english`, keyPress('-', ['control']))
  await expect.poll(zoomOfPage).toBe(90)
  await expect(indicator).toHaveText('%90')

  await indicator.click()
  await expect.poll(zoomOfPage).toBe(100)
  await expect(indicator).toBeHidden()

  await ui.evaluate(() => window.teneke.zoom('in'))
  await expect.poll(zoomOfPage).toBe(110)
  await sendInput(app, `${site.origin}/english`, keyPress('0', ['control']))
  await expect.poll(zoomOfPage).toBe(100)
})

test('find and zoom do nothing on the start page; bad requests are rejected', async () => {
  await ui.evaluate(() => window.teneke.newTab())
  await ui.evaluate(() => window.teneke.findInPage('kuş', true, false))
  await ui.evaluate(() => window.teneke.zoom('in'))
  await expect(ui.getByRole('button', { name: /^Yakınlaştırma/ })).toBeHidden()
  await expect(ui.evaluate(() => window.teneke.zoom('500' as never))).rejects.toThrow()
  await expect(ui.evaluate(() => window.teneke.findInPage('a\nb', true, false))).rejects.toThrow()
})
