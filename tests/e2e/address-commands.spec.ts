// Commands in the address bar ("… adresine git", "… ara"), typed here the way
// Windows voice typing (Win+H) would write them. Offline: the two search
// "engines" of dual search are pages of the local test site.
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { DUAL_SEARCH_TEST_ENV } from '../../src/main/app/dual-search-config'
import type { TabList } from '../../src/shared/ipc'
import { launchApp, startTestSite, tabUrl, uiPage, type TestSite } from './helpers'

let site: TestSite
let app: ElectronApplication
let ui: Page
let address: Locator
let hint: Locator

test.beforeEach(async () => {
  site = await startTestSite()
  app = await launchApp({
    env: {
      [DUAL_SEARCH_TEST_ENV]: JSON.stringify({
        left: `${site.origin}/fake-ddg?q=%s`,
        right: `${site.origin}/fake-google?q=%s`
      })
    }
  })
  ui = await uiPage(app)
  address = ui.getByLabel('Adres çubuğu')
  hint = ui.getByRole('status', { name: 'Komut' })
  await ui.evaluate(() => {
    window.teneke.onTabList((list) => {
      window.__tabList = list
    })
  })
})

test.afterEach(async () => {
  await app.close().catch(() => undefined)
  await site.close()
})

/** Addresses of the two panes of split view (left, right). */
async function splitUrls(): Promise<string[]> {
  const list: TabList | undefined = await ui.evaluate(() => window.__tabList)
  const split = list?.split
  if (!list || !split) return []
  const urlOf = (id: number): string => list.tabs.find((tab) => tab.id === id)?.url ?? ''
  return [urlOf(split.leftId), urlOf(split.rightId)]
}

async function say(text: string): Promise<void> {
  await address.click()
  await address.fill(text)
}

test('"… adresine git" shows where Enter will go, then opens that site', async () => {
  // A site the user added to the start page can be named.
  const base = (await ui.evaluate(() => window.teneke.getSettings())).startPage
  expect(
    await ui.evaluate((value) => window.teneke.setSetting('startPage', value), {
      ...base,
      customSites: [{ name: 'Deneme Sitesi', url: `${site.origin}/second` }]
    })
  ).toBe(true)

  await say('Deneme sitesi adresine git.')
  await expect(hint).toContainText(`${site.origin.replace('http://', '')}/second açılır`)
  await address.press('Enter')
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/second`)
  await expect(hint).toBeHidden()

  // A built-in site: only the preview is checked (no internet in tests).
  await say('gmail adresine git')
  await expect(hint).toHaveText('↵ mail.google.com açılır')
  await say('youtube aç')
  await expect(hint).toHaveText('↵ youtube.com açılır')
  // Not a command: no preview.
  await say('kapıyı aç')
  await expect(hint).toBeHidden()
  await address.press('Escape')
})

test('"… ara" searches for the words only; the setting turns commands off', async () => {
  await ui.getByRole('button', { name: 'İkili arama' }).click()

  await say('kuş ara')
  await expect(hint).toHaveText('↵ Aranır: kuş')
  await address.press('Enter')
  await expect
    .poll(splitUrls)
    .toEqual([`${site.origin}/fake-ddg?q=ku%C5%9F`, `${site.origin}/fake-google?q=ku%C5%9F`])

  // Off (Settings -> Arama): the same text is searched as it was typed.
  // (Both result pages must have loaded: a page that starts loading closes
  // the settings panel, by design.)
  await expect
    .poll(async () => {
      const list: TabList | undefined = await ui.evaluate(() => window.__tabList)
      return list?.tabs.some((item) => item.isLoading) ?? true
    })
    .toBe(false)
  await ui.getByRole('button', { name: 'Ayarlar', exact: true }).click()
  const settings = ui.getByRole('dialog', { name: 'Ayarlar' })
  // The box shows the stored value: it flips once the main process stored
  // the change, so it is clicked and the stored setting is awaited.
  await settings.getByLabel('Adres çubuğunda komutları anla').click()
  await expect
    .poll(async () => (await ui.evaluate(() => window.teneke.getSettings())).addressCommands)
    .toBe(false)
  await settings.press('Escape')

  await say('kuş ara')
  await expect(hint).toBeHidden()
  await address.press('Enter')
  await expect
    .poll(splitUrls)
    .toEqual([
      `${site.origin}/fake-ddg?q=ku%C5%9F%20ara`,
      `${site.origin}/fake-google?q=ku%C5%9F%20ara`
    ])
})
