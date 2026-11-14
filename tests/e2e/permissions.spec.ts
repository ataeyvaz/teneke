// Site permission question bar: camera, microphone, notifications and
// clipboard reading are asked per site. Chromium's fake camera/microphone
// stand in for real devices; nothing is recorded.
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { PERMISSION_BAR_HEIGHT, TAB_STRIP_HEIGHT, TOOLBAR_HEIGHT } from '../../src/shared/constants'
import {
  launchApp,
  pageAt,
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

const TOP = TAB_STRIP_HEIGHT + TOOLBAR_HEIGHT

test.beforeEach(async () => {
  site = await startTestSite()
  app = await launchApp({ args: ['--use-fake-device-for-media-stream'] })
  ui = await uiPage(app)
  bar = ui.getByRole('alert', { name: 'Site izni sorusu' })
})

test.afterEach(async () => {
  await app.close()
  await site.close()
})

async function openAsk(): Promise<Page> {
  await typeAddress(ui, `${site.origin}/ask`)
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/ask`)
  return pageAt(app, `${site.origin}/ask`)
}

function result(page: Page, key: string): Promise<unknown> {
  return page.evaluate((k) => (window as unknown as Record<string, unknown>)[k], key)
}

function answer(label: string): Promise<void> {
  return bar.getByRole('button', { name: label, exact: true }).click()
}

const pageTop = async (): Promise<number> => (await siteViewBounds(app))?.y ?? -1

test('a question names the site, takes room above the page, and "Reddet" is remembered', async () => {
  const page = await openAsk()
  await page.click('#notify')

  await expect(bar).toBeVisible()
  // The site name comes from the main process (http keeps its scheme).
  await expect(bar).toContainText(`${site.origin} sana bildirim göndermek istiyor`)
  await expect.poll(pageTop).toBe(TOP + PERMISSION_BAR_HEIGHT)
  const box = await bar.boundingBox()
  expect(box?.y).toBe(TOP)
  expect(box?.height).toBe(PERMISSION_BAR_HEIGHT)
  // Nothing is decided while the question is open.
  expect(await result(page, 'notify')).toBe('asking')

  await answer('Reddet')
  await expect.poll(() => result(page, 'notify')).toBe('denied')
  await expect(bar).toBeHidden()
  await expect.poll(pageTop).toBe(TOP)

  // Remembered: the site does not get to ask again.
  await page.click('#notify')
  await expect.poll(() => result(page, 'notify')).toBe('denied')
  await expect(bar).toBeHidden()
})

test('"Bu sefer izin ver" holds for this tab only', async () => {
  const page = await openAsk()
  await page.click('#camera')
  await expect(bar).toContainText('kameranı kullanmak istiyor')
  await answer('Bu sefer izin ver')
  await expect.poll(() => result(page, 'camera')).toBe('ok')
  await expect(bar).toBeHidden()

  // Same tab: no second question.
  await page.click('#camera')
  await expect.poll(() => result(page, 'camera')).toBe('ok')
  await expect(bar).toBeHidden()

  // Another tab of the same site is asked again.
  await ui.evaluate(() => window.teneke.newTab())
  await expect.poll(() => ui.getByRole('tab').count()).toBe(2)
  await typeAddress(ui, `${site.origin}/ask?second`)
  const second = await pageAt(app, `${site.origin}/ask?second`)
  await second.click('#camera')
  await expect(bar).toBeVisible()
  expect(await result(second, 'camera')).toBe('asking')
})

test('"Her zaman izin ver" is remembered for the site, per permission', async () => {
  const page = await openAsk()
  await page.click('#both')
  await expect(bar).toContainText('kameranı ve mikrofonunu kullanmak istiyor')
  await answer('Her zaman izin ver')
  await expect.poll(() => result(page, 'both')).toBe('ok')

  // Another tab of the site: camera works without a question...
  await ui.evaluate(() => window.teneke.newTab())
  await expect.poll(() => ui.getByRole('tab').count()).toBe(2)
  await typeAddress(ui, `${site.origin}/ask?second`)
  const second = await pageAt(app, `${site.origin}/ask?second`)
  await second.click('#camera')
  await expect.poll(() => result(second, 'camera')).toBe('ok')
  await expect(bar).toBeHidden()

  // ...but a permission that was not asked then is still a question.
  await second.click('#read')
  await expect(bar).toContainText('panoya kopyaladıklarını okumak istiyor')
  await answer('Reddet')
  await expect.poll(() => result(second, 'read')).toBe('error:NotAllowedError')
})

test('leaving the page closes the question; nothing is remembered', async () => {
  const page = await openAsk()
  await page.click('#notify')
  await expect(bar).toBeVisible()

  await typeAddress(ui, `${site.origin}/second`)
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/second`)
  await expect(bar).toBeHidden()
  await expect.poll(pageTop).toBe(TOP)

  // Back on the site: it may ask again.
  const again = await openAsk()
  await again.click('#notify')
  await expect(bar).toBeVisible()
})

test('the question belongs to its tab: hidden on another tab, back with its tab', async () => {
  const page = await openAsk()
  await page.click('#notify')
  await expect(bar).toBeVisible()

  await ui.evaluate(() => window.teneke.newTab())
  await expect.poll(() => ui.getByRole('tab').count()).toBe(2)
  await expect(bar).toBeHidden()

  await ui.getByRole('tab').first().click()
  await expect(bar).toBeVisible()
  await answer('Her zaman izin ver')
  await expect.poll(() => result(page, 'notify')).toBe('granted')
})

test('an embedded site never makes the browser ask', async () => {
  await typeAddress(ui, `${site.origin}/framed`)
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/framed`)
  const page = await pageAt(app, `${site.origin}/framed`)
  await expect.poll(() => result(page, 'frame')).toBe('error:NotAllowedError')
  await expect(bar).toBeHidden()
})

test('an embedded site may use what the user allowed the page that hands it over', async () => {
  const page = await openAsk()
  await page.click('#camera')
  await answer('Her zaman izin ver')
  await expect.poll(() => result(page, 'camera')).toBe('ok')

  await typeAddress(ui, `${site.origin}/framed`)
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/framed`)
  const framed = await pageAt(app, `${site.origin}/framed`)
  await expect.poll(() => result(framed, 'frame')).toBe('ok')
  await expect(bar).toBeHidden()
})

test('a question is seen even while the page fills the screen', async () => {
  const page = await openAsk()
  const fullscreen = (): Promise<boolean> =>
    app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]?.isFullScreen() ?? false)
  await page.click('#fullscreen')
  await expect.poll(fullscreen).toBe(true)
  await expect.poll(pageTop).toBe(0)

  await page.click('#notify')
  await expect(bar).toBeVisible()
  await expect.poll(pageTop).toBe(PERMISSION_BAR_HEIGHT)
  expect((await bar.boundingBox())?.y).toBe(0)

  await answer('Bu sefer izin ver')
  await expect.poll(() => result(page, 'notify')).toBe('granted')
  await expect.poll(pageTop).toBe(0)
  expect(await fullscreen()).toBe(true)
})

test('only the question on screen can be answered, and only by its id', async () => {
  const page = await openAsk()
  await page.click('#notify')
  await expect(bar).toBeVisible()
  // Buttons are usable only a moment after the bar appeared.
  await expect(bar.getByRole('button', { name: 'Reddet', exact: true })).toBeEnabled()

  const wrong = await ui.evaluate(() => window.teneke.answerPermission(9999, 'allow-always'))
  expect(wrong).toBe(false)
  await expect(
    ui.evaluate(() => window.teneke.answerPermission(1, 'yes' as never))
  ).rejects.toThrow()
  expect(await result(page, 'notify')).toBe('asking')
  await expect(bar).toBeVisible()

  // A website has no way to answer: it has no such API at all.
  expect(await page.evaluate(() => 'teneke' in window)).toBe(false)
})
