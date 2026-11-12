import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { DEFAULT_SETTINGS, type Settings } from '../../src/shared/settings'
import { launchApp, startTestSite, tabUrl, typeAddress, uiPage, type TestSite } from './helpers'

let site: TestSite
let app: ElectronApplication
let ui: Page

declare global {
  interface Window {
    __settings?: Settings
  }
}

test.beforeEach(async () => {
  site = await startTestSite()
  app = await launchApp()
  ui = await uiPage(app)
})

test.afterEach(async () => {
  await app.close().catch(() => undefined)
  await site.close()
})

test('starts with the defaults and pushes every change to the UI', async () => {
  expect(await ui.evaluate(() => window.teneke.getSettings())).toEqual(DEFAULT_SETTINGS)
  await ui.evaluate(() => {
    window.teneke.onSettings((settings) => {
      window.__settings = settings
    })
  })
  expect(await ui.evaluate(() => window.teneke.setSetting('dualSearch', true))).toBe(true)
  await expect.poll(() => ui.evaluate(() => window.__settings?.dualSearch)).toBe(true)
  // The toolbar switch follows the setting.
  await expect(ui.getByRole('button', { name: 'İkili arama' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
})

test('search engine and home page settings are used', async () => {
  await ui.evaluate(() => window.teneke.setSetting('searchEngine', 'bing'))
  await typeAddress(ui, 'teneke tarayici')
  // Offline the load fails, but the address shows which engine was asked.
  await expect.poll(() => tabUrl(app)).toContain('bing.com/search?q=teneke%20tarayici')

  await ui.evaluate((url) => window.teneke.setSetting('homepage', url), `${site.origin}/second`)
  await ui.evaluate(() => window.teneke.newTab())
  await expect
    .poll(() => app.windows().some((page) => page.url() === `${site.origin}/second`))
    .toBe(true)
})

test('invalid values are rejected; the UI can never send a download folder path', async () => {
  const results = await ui.evaluate(async () => {
    const set = window.teneke.setSetting as (key: unknown, value: unknown) => Promise<boolean>
    const outcome = (promise: Promise<boolean>): Promise<string> =>
      promise.then(
        (ok) => (ok ? 'accepted' : 'refused'),
        () => 'rejected'
      )
    return Promise.all([
      outcome(set('homepage', 'javascript:alert(1)')),
      outcome(set('homepage', 'file:///C:/Windows/win.ini')),
      outcome(set('searchEngine', 'evil')),
      outcome(set('downloadDirectory', 'C:\\Windows\\System32')),
      outcome(set('__proto__', { polluted: true })),
      outcome(set('downloadDirectory', null))
    ])
  })
  expect(results).toEqual(['refused', 'refused', 'refused', 'rejected', 'rejected', 'accepted'])
  expect(await ui.evaluate(() => window.teneke.getSettings())).toEqual(DEFAULT_SETTINGS)
})

test('downloads go to the folder picked in the dialog, with a safe file name', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'teneke-downloads-'))
  try {
    // Stand-in for the OS folder dialog (no real window in tests).
    await app.evaluate(({ dialog }, chosen) => {
      dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [chosen] })
    }, folder)
    await ui.evaluate(() => window.teneke.chooseDownloadDirectory())
    expect((await ui.evaluate(() => window.teneke.getSettings())).downloadDirectory).toBe(folder)

    await typeAddress(ui, `${site.origin}/download.txt`)
    await expect.poll(() => readdirSync(folder)).toEqual(['teneke-indirme.txt'])
    await expect
      .poll(() => readFileSync(join(folder, 'teneke-indirme.txt'), 'utf8'))
      .toBe('teneke e2e download')
    // Nothing escaped the folder.
    expect(existsSync(join(folder, '..', 'teneke-indirme.txt'))).toBe(false)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test('Google searches open without AI answers while the setting is on', async () => {
  const hasWebView = async (): Promise<boolean> => {
    const url = await tabUrl(app)
    return url.includes('udm=14') || url.includes('udm%3D14')
  }
  await typeAddress(ui, 'https://www.google.com/search?q=teneke')
  await expect.poll(hasWebView).toBe(true)

  await ui.evaluate(() => window.teneke.setSetting('hideGoogleAi', false))
  await typeAddress(ui, 'https://www.google.com/search?q=teneke2')
  await expect.poll(() => tabUrl(app)).toContain('teneke2')
  expect(await hasWebView()).toBe(false)
})

test('weather place search answers with a list (empty offline)', async () => {
  const places = await ui.evaluate(() => window.teneke.searchWeatherPlaces('Kadıköy'))
  expect(Array.isArray(places)).toBe(true)
  const rejected = await ui.evaluate(() =>
    (window.teneke.searchWeatherPlaces as (q: unknown) => Promise<unknown>)('x'.repeat(500)).then(
      () => 'accepted',
      () => 'rejected'
    )
  )
  expect(rejected).toBe('rejected')
})
