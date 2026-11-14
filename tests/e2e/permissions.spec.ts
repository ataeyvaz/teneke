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

// ---- Management: settings list, toolbar button, tabs in a call ----

const siteButton = (): Locator => ui.getByRole('button', { name: 'Site izinleri' })

test('settings list shows remembered answers; ✕ forgets one and the site asks again', async () => {
  const page = await openAsk()
  await page.click('#camera')
  await answer('Her zaman izin ver')
  await expect.poll(() => result(page, 'camera')).toBe('ok')
  await page.click('#notify')
  await answer('Reddet')
  await expect.poll(() => result(page, 'notify')).toBe('denied')

  await ui.getByRole('button', { name: 'Ayarlar' }).click()
  const list = ui.getByRole('list', { name: 'Site izinleri' })
  await expect(list).toContainText(site.origin)
  await expect(list).toContainText('Kamera: izinli')
  await expect(list).toContainText('Bildirimler: reddedildi')

  await list.getByRole('button', { name: `${site.origin} için Kamera kararını sil` }).click()
  await expect(list).not.toContainText('Kamera')
  await expect(list).toContainText('Bildirimler: reddedildi')
  await ui.getByRole('button', { name: 'Ayarları kapat' }).click()

  // Forgotten: the camera is a question again; the refusal still holds.
  await page.click('#camera')
  await expect(bar).toContainText('kameranı kullanmak istiyor')
  await answer('Reddet')
  await page.click('#notify')
  await expect.poll(() => result(page, 'notify')).toBe('denied')
  await expect(bar).toBeHidden()
})

test('the settings list only forgets entries it really has', async () => {
  const page = await openAsk()
  await page.click('#camera')
  await answer('Her zaman izin ver')
  await expect.poll(() => result(page, 'camera')).toBe('ok')

  const entries = await ui.evaluate(() => window.teneke.listSitePermissions())
  expect(entries).toEqual([
    { site: site.origin, label: site.origin, kind: 'camera', decision: 'allow' }
  ])
  // An unknown site or kind changes nothing; malformed input is rejected.
  const same = await ui.evaluate(() =>
    window.teneke.removeSitePermission('https://nobody.example', 'camera')
  )
  expect(same).toEqual(entries)
  await expect(
    ui.evaluate(() => window.teneke.removeSitePermission('', 'usb' as never))
  ).rejects.toThrow()
  expect(await ui.evaluate(() => window.teneke.listSitePermissions())).toEqual(entries)
})

test('the toolbar button marks a page that was let use the camera, until it is left', async () => {
  // A new tab shows no website: no button, and no menu to open.
  await expect(siteButton()).toBeHidden()
  expect(await ui.evaluate(() => window.teneke.showSiteMenu())).toBe(false)

  const page = await openAsk()
  await expect(siteButton()).toBeVisible()
  await expect(siteButton()).toHaveAttribute('aria-pressed', 'false')

  await page.click('#camera')
  await answer('Bu sefer izin ver')
  await expect.poll(() => result(page, 'camera')).toBe('ok')
  await expect(siteButton()).toHaveAttribute('aria-pressed', 'true')
  await expect(siteButton()).toHaveAttribute('title', /kamerayı kullanabilir/)

  // Another tab is not marked; back on the tab the mark is there again.
  await ui.evaluate(() => window.teneke.newTab())
  await expect.poll(() => ui.getByRole('tab').count()).toBe(2)
  await expect(siteButton()).toBeHidden()
  await ui.getByRole('tab').first().click()
  await expect(siteButton()).toHaveAttribute('aria-pressed', 'true')

  // Leaving the page ends it.
  await typeAddress(ui, `${site.origin}/second`)
  await pageAt(app, `${site.origin}/second`)
  await expect(siteButton()).toHaveAttribute('aria-pressed', 'false')
})

test('a tab that was let use the camera is not put to sleep', async () => {
  // Tabs fall asleep after 1.5 s in the background (instead of 30 minutes).
  await app.close()
  app = await launchApp({
    args: ['--use-fake-device-for-media-stream'],
    env: { TENEKE_E2E_TAB_SLEEP_MS: '1500' }
  })
  ui = await uiPage(app)
  bar = ui.getByRole('alert', { name: 'Site izni sorusu' })
  const openPages = (): Promise<string[]> =>
    app.evaluate(({ webContents }) => webContents.getAllWebContents().map((w) => w.getURL()))

  const page = await openAsk()
  await page.click('#camera')
  await answer('Bu sefer izin ver')
  await expect.poll(() => result(page, 'camera')).toBe('ok')

  // A plain second tab, then a third one on top: the plain one sleeps...
  await ui.evaluate(() => window.teneke.newTab())
  await typeAddress(ui, `${site.origin}/second`)
  await expect.poll(openPages).toContain(`${site.origin}/second`)
  await ui.evaluate(() => window.teneke.newTab())
  await expect.poll(openPages, { timeout: 10_000 }).not.toContain(`${site.origin}/second`)
  // ...the one that may be in a call stays.
  expect(await openPages()).toContain(`${site.origin}/ask`)
})

// ---- Site menu and pop-ups ----
// The native menu cannot be clicked from a test, so the menu the app builds
// is caught instead of shown, and its entries are "clicked" by their labels.

interface CaughtItem {
  label?: string
  click?: () => void
  submenu?: CaughtItem[]
}
type CaughtMenu = { __siteMenu?: CaughtItem[] }

async function catchMenus(): Promise<void> {
  await app.evaluate(({ Menu }) => {
    Menu.buildFromTemplate = ((template: CaughtItem[]) => {
      ;(globalThis as unknown as CaughtMenu).__siteMenu = template
      return { popup: () => undefined }
    }) as unknown as typeof Menu.buildFromTemplate
  })
}

/** Opens the site menu and clicks the entry found by label starts (submenu path). */
async function siteMenuClick(...path: string[]): Promise<string[]> {
  expect(await ui.evaluate(() => window.teneke.showSiteMenu())).toBe(true)
  return app.evaluate((_electron, path) => {
    let items = (globalThis as unknown as CaughtMenu).__siteMenu ?? []
    const top = items.map((item) => item.label ?? '-')
    for (const [index, start] of path.entries()) {
      const item = items.find((candidate) => candidate.label?.startsWith(start))
      if (!item) throw new Error(`no menu entry "${start}" in: ${top.join(' | ')}`)
      if (index === path.length - 1) item.click?.()
      else items = item.submenu ?? []
    }
    return top
  }, path)
}

const blockedMark = (): Locator => ui.getByRole('button', { name: 'Açılır pencere engellendi' })
const openUrls = (): Promise<string[]> =>
  app.evaluate(({ webContents }) =>
    webContents
      .getAllWebContents()
      .map((w) => w.getURL())
      .filter((url) => url.startsWith('http'))
      .sort()
  )

test('site menu: a choice made before the site asks decides without a question', async () => {
  await catchMenus()
  const page = await openAsk()
  const labels = await siteMenuClick('Kamera', 'Her zaman izin ver')
  expect(labels[0]).toBe(`${site.origin} için izinler`)
  expect(labels).toContain('Kamera: sorulur')

  await page.click('#camera')
  await expect.poll(() => result(page, 'camera')).toBe('ok')
  await expect(bar).toBeHidden()

  expect(await siteMenuClick('Mikrofon', 'Reddet')).toContain('Kamera: izinli')
  await page.click('#both')
  await expect.poll(() => result(page, 'both')).toBe('error:NotAllowedError')
  await expect(bar).toBeHidden()

  // "Sor": the camera is a question again.
  await siteMenuClick('Kamera', 'Sor')
  await page.click('#camera')
  await expect(bar).toContainText('kameranı kullanmak istiyor')
})

test('a blocked pop-up shows a mark; it can be opened from the menu; leaving the page clears it', async () => {
  await catchMenus()
  await typeAddress(ui, `${site.origin}/popup-once`)
  await expect(blockedMark()).toBeVisible()
  await expect(blockedMark()).toHaveAttribute('title', /1 açılır pencere/)
  expect(await openUrls()).toEqual([`${site.origin}/popup-once`])

  const labels = await siteMenuClick('Engellenen pencereyi aç')
  expect(labels).toContain('Bu sayfa 1 açılır pencere açmak istedi')
  await expect.poll(openUrls).toEqual([`${site.origin}/child`, `${site.origin}/popup-once`])
  await expect.poll(() => ui.getByRole('tab').count()).toBe(2)

  // Back on the page that was blocked: the mark is still there; leaving ends it.
  await ui.getByRole('tab').first().click()
  await expect(blockedMark()).toBeVisible()
  await typeAddress(ui, `${site.origin}/second`)
  await pageAt(app, `${site.origin}/second`)
  await expect(blockedMark()).toBeHidden()
})

test('a site the user allowed may open pop-ups without a click — as tabs, never as windows', async () => {
  await catchMenus()
  await typeAddress(ui, `${site.origin}/popup-once`)
  await expect(blockedMark()).toBeVisible()
  await siteMenuClick('Açılır pencereler', 'Her zaman izin ver')

  await ui.evaluate(() => window.teneke.reload())
  await expect.poll(openUrls).toEqual([`${site.origin}/child`, `${site.origin}/popup-once`])
  await expect.poll(() => ui.getByRole('tab').count()).toBe(2)
  expect(await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length)).toBe(1)
  await ui.getByRole('tab').first().click()
  await expect(blockedMark()).toBeHidden()

  // In the settings list like every remembered answer; ✕ blocks again.
  expect(await ui.evaluate(() => window.teneke.listSitePermissions())).toEqual([
    { site: site.origin, label: site.origin, kind: 'popups', decision: 'allow' }
  ])
  await ui.evaluate((origin) => window.teneke.removeSitePermission(origin, 'popups'), site.origin)
  await ui.evaluate(() => window.teneke.reload())
  await expect(blockedMark()).toBeVisible()
  await expect.poll(() => ui.getByRole('tab').count()).toBe(2)
})
