// Fire button (owner decision 2026-11-16): one action deletes the browsing
// data; protected ("fireproof") sites keep their cookies and site data, the
// tabs stay open but forget their back/forward lists.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { CONTENT_PARTITION } from '../../src/shared/constants'
import {
  keyPress,
  launchApp,
  pageAt,
  sendInput,
  startTestSite,
  tabUrl,
  typeAddress,
  uiPage,
  type TestSite
} from './helpers'

let site: TestSite
let app: ElectronApplication
let ui: Page
let port: string

test.beforeEach(async () => {
  site = await startTestSite()
  port = new URL(site.origin).port
  app = await launchApp({
    args: [
      '--host-resolver-rules=MAP keep.test-site.com 127.0.0.1, MAP burn.test-site.com 127.0.0.1'
    ]
  })
  ui = await uiPage(app)
  // The local test site answers on http only.
  await ui.evaluate(() => window.teneke.setSetting('httpsOnly', false))
})

test.afterEach(async () => {
  await app.close()
  await site.close()
})

const cookieNames = (): Promise<string[]> =>
  app.evaluate(async ({ session }, partition) => {
    const cookies = await session.fromPartition(partition).cookies.get({})
    return cookies.map((cookie) => `${cookie.domain ?? ''}:${cookie.name}`).sort()
  }, CONTENT_PARTITION)

async function visit(host: string, path: string, store = true): Promise<Page> {
  const url = `http://${host}:${port}${path}`
  await typeAddress(ui, url)
  await expect.poll(() => tabUrl(app)).toBe(url)
  const page = await pageAt(app, url)
  if (!store) return page
  // What a site keeps: a cookie and local storage.
  await page.evaluate(() => {
    document.cookie = 'sid=1; path=/'
    localStorage.setItem('k', 'v')
  })
  return page
}

test('"all" deletes cookies, site data, history and back/forward; protected sites keep theirs', async () => {
  await visit('keep.test-site.com', '/')
  await visit('burn.test-site.com', '/')
  const page = await visit('burn.test-site.com', '/second')
  expect(await cookieNames()).toEqual(['burn.test-site.com:sid', 'keep.test-site.com:sid'])
  await ui.evaluate(() => window.teneke.setSetting('fireproofSites', ['keep.test-site.com']))

  const preview = await ui.evaluate(() => window.teneke.firePreview('hour'))
  expect(preview).toEqual({ range: 'hour', sites: 1, protectedSites: ['keep.test-site.com'] })

  const result = await ui.evaluate(() => window.teneke.fireBurn('all'))
  expect(result).toEqual({ ok: true, sites: null })
  expect(await cookieNames()).toEqual(['keep.test-site.com:sid'])
  // The tab stays on its page (reloaded), without anywhere to go back to.
  await expect.poll(() => tabUrl(app)).toBe(`http://burn.test-site.com:${port}/second`)
  await expect
    .poll(() =>
      app.evaluate(({ webContents }, url) => {
        const tab = webContents.getAllWebContents().find((w) => w.getURL() === url)
        return tab ? tab.navigationHistory.canGoBack() : null
      }, `http://burn.test-site.com:${port}/second`)
    )
    .toBe(false)
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('k')).catch(() => 'reloading'))
    .toBeNull()
  const history = await ui.evaluate(() => window.teneke.historyList('', null))
  expect(history.entries).toEqual([])

  // The protected site still has its local storage.
  const kept = await visit('keep.test-site.com', '/second', false)
  await expect
    .poll(() => kept.evaluate(() => localStorage.getItem('k')).catch(() => 'navigating'))
    .toBe('v')
})

test('a range deletes only the sites visited in it', async () => {
  await visit('burn.test-site.com', '/')
  // keep.test-site.com was "visited" two hours ago: outside the last hour.
  await app.evaluate(({ session }, partition) => {
    void session
      .fromPartition(partition)
      .cookies.set({ url: 'http://keep.test-site.com/', name: 'old', value: '1' })
  }, CONTENT_PARTITION)
  await expect.poll(cookieNames).toEqual(['burn.test-site.com:sid', 'keep.test-site.com:old'])
  expect(await ui.evaluate(() => window.teneke.fireBurn('hour'))).toEqual({ ok: true, sites: 1 })
  expect(await cookieNames()).toEqual(['keep.test-site.com:old'])
})

test('the fire IPC accepts known ranges only', async () => {
  const burn = await ui.evaluate(async () => {
    const call = window.teneke.fireBurn as (range: unknown) => Promise<unknown>
    try {
      await call('week')
      return 'accepted'
    } catch {
      return 'rejected'
    }
  })
  expect(burn).toBe('rejected')
})

test('the fire dialog: Ctrl+Shift+Del from a page, pick a range, burn; no button in a private window', async () => {
  const pageUrl = `http://burn.test-site.com:${port}/`
  await visit('burn.test-site.com', '/')
  await sendInput(app, pageUrl, keyPress('Delete', ['control', 'shift']))
  const dialog = ui.getByRole('dialog', { name: 'Yangın düğmesi' })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('1 sitenin verileri silinir')
  await dialog.getByRole('radio', { name: 'Tümü' }).check()
  await expect(dialog).toContainText('bütün sitelerin')
  // Esc closes without burning.
  await dialog.press('Escape')
  await expect(dialog).toBeHidden()
  expect(await cookieNames()).toEqual(['burn.test-site.com:sid'])

  // Reopened: it starts again at the smallest range.
  await ui.getByRole('button', { name: 'Yangın düğmesi' }).click()
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Yak' }).click()
  await expect(dialog).toBeHidden()
  await expect(ui.getByRole('status', { name: 'Ekran görüntüsü sonucu' })).toContainText(
    '1 sitenin verileri silindi'
  )
  expect(await cookieNames()).toEqual([])

  await sendInput(app, pageUrl, keyPress('N', ['control', 'shift']))
  let privateUi: Page | undefined
  await expect
    .poll(() => {
      privateUi = app.windows().find((p) => p.url().includes('private=1'))
      return privateUi !== undefined
    })
    .toBe(true)
  if (!privateUi) throw new Error('no private window')
  await privateUi.getByLabel('Adres çubuğu').waitFor()
  await expect(privateUi.getByRole('button', { name: 'Ayarlar' })).toBeVisible()
  await expect(privateUi.getByRole('button', { name: 'Yangın düğmesi' })).toHaveCount(0)
})

/** A real Enter: the char event is what submits a form. */
const ENTER = [
  { type: 'keyDown', keyCode: 'Return' },
  { type: 'char', keyCode: String.fromCharCode(13) },
  { type: 'keyUp', keyCode: 'Return' }
]

test('after a login the site is offered for protection; "Koru" protects it, "Hayır" never asks again', async () => {
  const loginUrl = `http://burn.test-site.com:${port}/login`
  const login = async (): Promise<void> => {
    await typeAddress(ui, loginUrl)
    await expect.poll(() => tabUrl(app)).toBe(loginUrl)
    const page = await pageAt(app, loginUrl)
    await page.fill('#pass', 'secret')
    await page.focus('#pass')
    await sendInput(app, loginUrl, ENTER)
    await expect.poll(() => tabUrl(app)).toContain('/second')
  }
  const offer = ui.getByRole('group', { name: 'Yangın koruması önerisi' })

  // An empty password field is no login.
  await typeAddress(ui, loginUrl)
  await expect.poll(() => tabUrl(app)).toBe(loginUrl)
  await (await pageAt(app, loginUrl)).focus('#pass')
  await sendInput(app, loginUrl, ENTER)
  await expect.poll(() => tabUrl(app)).toContain('/second')
  await expect(offer).toHaveCount(0)

  await login()
  await expect(offer).toContainText('test-site.com oturumu yangından korunsun mu?')
  await offer.getByRole('button', { name: 'Koru' }).click()
  await expect(offer).toHaveCount(0)
  expect((await ui.evaluate(() => window.teneke.getSettings())).fireproofSites).toEqual([
    'test-site.com'
  ])

  // Protected: not offered again.
  await login()
  await ui.evaluate(() => window.teneke.setSetting('fireproofSites', []))
  await expect(offer).toHaveCount(0)
  // "Hayır": never for this site.
  await login()
  await offer.getByRole('button', { name: 'Hayır' }).click()
  expect((await ui.evaluate(() => window.teneke.getSettings())).fireproofDeclined).toEqual([
    'test-site.com'
  ])
  await login()
  await expect(offer).toHaveCount(0)
  // Nothing to answer once the offer is gone.
  expect(await ui.evaluate(() => window.teneke.fireSuggestionAnswer('protect'))).toBe(false)
})
