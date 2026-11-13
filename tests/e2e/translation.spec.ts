import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import {
  contentPage,
  launchApp,
  startTestSite,
  tabUrl,
  typeAddress,
  uiPage,
  type TestSite
} from './helpers'

// The stand-in engine "translates" by tagging: "[en-tr] text". The real
// engine is checked by tests/compat/translation.spec.ts (needs internet).
let app: ElectronApplication
let site: TestSite
let ui: Page

test.beforeEach(async () => {
  site = await startTestSite()
  app = await launchApp({
    env: { TENEKE_E2E_FAKE_TRANSLATION: '1' },
    // Google Translate never answers here: the tests stay offline.
    args: ['--host-resolver-rules=MAP translate.google.com 127.0.0.1:1']
  })
  ui = await uiPage(app)
})

test.afterEach(async () => {
  await app.close()
  await site.close()
})

async function open(path: string): Promise<Page> {
  await typeAddress(ui, `${site.origin}${path}`)
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}${path}`)
  return contentPage(app)
}

const translateButton = (): ReturnType<Page['getByRole']> =>
  ui.getByRole('button', { name: /^(Çevir|Orijinali göster|Google ile çevir)/ })

test('an English page is translated in place and put back; links keep working', async () => {
  const page = await open('/english')
  await expect(translateButton()).toHaveText('Çevir')

  await translateButton().click()
  await expect(translateButton()).toHaveText('Orijinali göster')
  await expect(page.locator('h1')).toHaveText('[en-tr] Welcome to the test page')
  // The paragraph is one piece (context for the engine); its link is the page's own element.
  await expect(page.locator('#para')).toHaveText(
    '[en-tr] This is a page that you can read in your own language, and it is easy to use for all of the people who visit it.'
  )
  await page.locator('#link').click()
  expect(await page.evaluate(() => (window as unknown as { linkClicks?: number }).linkClicks)).toBe(
    1
  )
  // Code and "notranslate" stay untouched.
  await expect(page.locator('#code')).toHaveText('const value = 1')
  await expect(page.locator('#keep')).toHaveText('Teneke brand name')
  // The page's own scripts cannot see the translation's helper state.
  expect(await page.evaluate(() => '__tenekeTranslation' in window)).toBe(false)

  await translateButton().click()
  await expect(translateButton()).toHaveText('Çevir')
  await expect(page.locator('h1')).toHaveText('Welcome to the test page')
  await expect(page.locator('#para a')).toHaveText('easy to use')
  await page.locator('#link').click()
  expect(await page.evaluate(() => (window as unknown as { linkClicks?: number }).linkClicks)).toBe(
    2
  )

  // A new page drops the translated state.
  await translateButton().click()
  await expect(translateButton()).toHaveText('Orijinali göster')
  await page.reload()
  await expect(translateButton()).toHaveText('Çevir')
})

test('a Turkish page offers nothing; another language offers Google Translate', async () => {
  await open('/english')
  await expect(translateButton()).toBeVisible()
  await open('/turkish')
  await expect(translateButton()).toBeHidden()

  await open('/german')
  await expect(translateButton()).toHaveText('Google ile çevir')
  await expect(translateButton()).toHaveAttribute('title', /Google üzerinden/)
  // Only the address is checked (Google is mapped to a closed local port).
  await app.evaluate(({ webContents }) => {
    const tab = webContents.getAllWebContents().find((w) => !w.getURL().startsWith('app://'))
    tab?.on('did-start-navigation', (details) => {
      if (!details.isMainFrame || !details.url.includes('translate.google')) return
      ;(globalThis as { googleUrl?: string }).googleUrl = details.url
    })
  })
  await translateButton().click()
  await expect
    .poll(() => app.evaluate(() => (globalThis as { googleUrl?: string }).googleUrl))
    .toBe(
      `https://translate.google.com/translate?sl=auto&tl=tr&u=${encodeURIComponent(`${site.origin}/german`)}`
    )
})

test('translating into English: setting changes the offer', async () => {
  expect(await ui.evaluate(() => window.teneke.setSetting('translationTarget', 'en'))).toBe(true)
  expect(
    await ui.evaluate(() =>
      (window.teneke.setSetting as (key: string, value: unknown) => Promise<boolean>)(
        'translationTarget',
        'de'
      )
    )
  ).toBe(false)
  await open('/english')
  await expect(translateButton()).toBeHidden()
  const page = await open('/turkish')
  await translateButton().click()
  await expect(page.locator('p')).toContainText('[tr-en] Bu sayfa')
  // Asking for an action that does not fit the page does nothing.
  expect(await ui.evaluate(() => window.teneke.translatePage('google'))).toBe(false)
})
