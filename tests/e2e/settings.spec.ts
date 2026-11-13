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
  await ui.evaluate(() => window.teneke.setSetting('newTabPage', 'homepage'))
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

test('⚙ opens the settings panel over the page; choices are saved; Esc closes it', async () => {
  await typeAddress(ui, `${site.origin}/`)
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/`)
  const toolbarHeight = await ui.evaluate(() => window.innerHeight)
  const pageVisible = (): Promise<boolean> =>
    app.evaluate(({ BaseWindow }) => {
      const views = BaseWindow.getAllWindows()[0]?.contentView.children ?? []
      return views.some(
        (view) =>
          'webContents' in view &&
          !(view as Electron.WebContentsView).webContents.getURL().startsWith('app://') &&
          view.getVisible()
      )
    })
  expect(await pageVisible()).toBe(true)

  await ui.getByRole('button', { name: 'Ayarlar' }).click()
  const panel = ui.getByRole('dialog', { name: 'Ayarlar' })
  await expect(panel).toBeVisible()
  // The panel covers the page area; the website is hidden meanwhile.
  await expect.poll(() => ui.evaluate(() => window.innerHeight)).toBeGreaterThan(toolbarHeight)
  await expect.poll(pageVisible).toBe(false)

  const stored = (): Promise<Settings> => ui.evaluate(() => window.teneke.getSettings())
  // (The boxes show the stored value once the main process saved it, so the
  // test clicks and then checks the stored setting and the box.)
  const bing = panel.getByRole('radio', { name: 'Bing' })
  await bing.click()
  await expect.poll(async () => (await stored()).searchEngine).toBe('bing')
  await expect(bing).toBeChecked()

  const homepage = panel.getByLabel('Ana sayfa adresi')
  await homepage.fill('kedi mama')
  await panel.getByRole('button', { name: 'Kaydet' }).click()
  await expect(panel.getByRole('status')).toContainText('web adresi değil')
  await homepage.fill(`${new URL(site.origin).host}/second`)
  await panel.getByRole('button', { name: 'Kaydet' }).click()
  await expect(panel.getByRole('status')).toContainText('Kaydedildi')
  expect((await stored()).homepage).toBe(`${site.origin}/second`)

  await panel.getByLabel("Google'da yapay zeka özetini gizle").click()
  await expect.poll(async () => (await stored()).hideGoogleAi).toBe(false)
  await panel.getByLabel('Başlıkta hava durumunu göster').click()
  await expect.poll(async () => (await stored()).weather.enabled).toBe(false)
  await expect(panel.getByLabel('Başlıkta hava durumunu göster')).not.toBeChecked()

  // Esc closes the panel; the page comes back.
  await ui.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect.poll(() => ui.evaluate(() => window.innerHeight)).toBe(toolbarHeight)
  await expect.poll(pageVisible).toBe(true)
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

test('encrypted DNS: picking a provider makes every name lookup go through it', async () => {
  // The test provider sits on port 9, which Chromium refuses to connect to:
  // ERR_UNSAFE_PORT can only come from an attempt to use the provider, so it
  // proves lookups go through it (and do not fall back to plain DNS).
  await app.close()
  app = await launchApp({ env: { TENEKE_E2E_DOH_TEMPLATE: 'https://127.0.0.1:9/dns-query' } })
  ui = await uiPage(app)
  const lookup = (): Promise<string> =>
    app.evaluate(async ({ webContents }) => {
      const tab = webContents.getAllWebContents().find((w) => !w.getURL().startsWith('app://'))
      if (!tab) return 'no tab'
      try {
        await tab.session.resolveHost('teneke-e2e-dns-check.com', { cacheUsage: 'disallowed' })
        return 'resolved'
      } catch (error) {
        return String(error)
      }
    })

  // Default (automatic): the test provider is not used.
  expect(await lookup()).not.toMatch(/ERR_UNSAFE_PORT/)
  expect(await ui.evaluate(() => window.teneke.setSetting('secureDns', 'cloudflare'))).toBe(true)
  await expect.poll(lookup).toMatch(/ERR_UNSAFE_PORT/)

  // The panel shows the choice.
  await ui.getByRole('button', { name: 'Ayarlar' }).click()
  await expect(ui.getByRole('radio', { name: /Cloudflare/ })).toBeChecked()
  // The radio follows the stored setting, so it turns on only after main
  // confirmed it (check() would expect it on at once): click, then wait.
  await ui.getByRole('radio', { name: /Otomatik/ }).click()
  await expect(ui.getByRole('radio', { name: /Otomatik/ })).toBeChecked()
  await expect
    .poll(() => ui.evaluate(() => window.teneke.getSettings().then((s) => s.secureDns)))
    .toBe('automatic')
})
