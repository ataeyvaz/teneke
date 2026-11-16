// Fire button (owner decision 2026-11-16): one action deletes the browsing
// data; protected ("fireproof") sites keep their cookies and site data, the
// tabs stay open but forget their back/forward lists.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { CONTENT_PARTITION } from '../../src/shared/constants'
import {
  launchApp,
  pageAt,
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
