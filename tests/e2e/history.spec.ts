// Browsing history: visits are recorded by the main process, shown in the
// history page (Ctrl+H), opened and deleted by id.
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import {
  keyPress,
  launchApp,
  sendInput,
  startTestSite,
  tabUrl,
  typeAddress,
  uiPage,
  type TestSite
} from './helpers'

let app: ElectronApplication
let site: TestSite
let ui: Page
let panel: Locator

test.beforeEach(async () => {
  site = await startTestSite()
  app = await launchApp()
  ui = await uiPage(app)
  panel = ui.getByRole('dialog', { name: 'Geçmiş' })
})

test.afterEach(async () => {
  await app.close()
  await site.close()
})

async function visit(path: string): Promise<void> {
  await typeAddress(ui, `${site.origin}${path}`)
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}${path}`)
}

const recorded = async (): Promise<string[]> =>
  (await ui.evaluate(() => window.teneke.historyList('', null))).entries.map((entry) => entry.url)

test('visited pages are recorded with their titles; failed loads and blank pages are not', async () => {
  // A port nobody listens on: the load fails and shows our error page.
  const dead = await startTestSite()
  const deadOrigin = dead.origin
  await dead.close()

  await visit('/')
  await visit('/second')
  await typeAddress(ui, `${deadOrigin}/`)
  await expect(ui.getByRole('alert')).toBeVisible()

  await expect.poll(recorded).toEqual([`${site.origin}/second`, `${site.origin}/`])
  const [newest] = (await ui.evaluate(() => window.teneke.historyList('', null))).entries
  await expect
    .poll(
      async () => (await ui.evaluate(() => window.teneke.historyList('', null))).entries[0]?.title
    )
    .toBe('Second Page')
  expect(newest?.url).toBe(`${site.origin}/second`)
})

test('Ctrl+H shows the history; a click opens a page, ✕ deletes one, search narrows', async () => {
  await visit('/')
  await visit('/second')
  await expect.poll(recorded).toHaveLength(2)

  await sendInput(app, `${site.origin}/second`, keyPress('H', ['control']))
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('region', { name: 'Bugün' })).toBeVisible()
  const rows = panel.getByRole('listitem')
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('Second Page')

  await panel.getByLabel('Geçmişte ara').fill('second')
  await expect(rows).toHaveCount(1)
  await panel.getByLabel('Geçmişte ara').fill('')
  await expect(rows).toHaveCount(2)

  await panel.getByRole('button', { name: 'Teneke Test Page geçmişten sil' }).click()
  await expect(rows).toHaveCount(1)
  await expect.poll(recorded).toEqual([`${site.origin}/second`])

  // Opening a visit goes there and closes the page.
  await visit('/tall')
  await sendInput(app, `${site.origin}/tall`, keyPress('H', ['control']))
  await expect(panel).toBeVisible()
  await panel.getByRole('button', { name: /^Second Page 127/ }).click()
  await expect(panel).toBeHidden()
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/second`)
})

test('"Tüm geçmişi sil" asks first, then empties the history', async () => {
  await visit('/')
  await visit('/second')
  await expect.poll(recorded).toHaveLength(2)

  await ui.getByRole('button', { name: 'Ayarlar', exact: true }).click()
  const settings = ui.getByRole('dialog', { name: 'Ayarlar' })
  await expect(settings.getByLabel('Geçmişi saklama süresi')).toHaveValue('90')
  await settings.getByRole('button', { name: 'Geçmişi aç (Ctrl+H)' }).click()
  await expect(panel).toBeVisible()

  await panel.getByRole('button', { name: 'Tüm geçmişi sil' }).click()
  await expect(panel).toContainText('Tüm geçmiş silinsin mi?')
  await panel.getByRole('button', { name: 'Vazgeç' }).click()
  expect(await recorded()).toHaveLength(2)

  await panel.getByRole('button', { name: 'Tüm geçmişi sil' }).click()
  await panel.getByRole('button', { name: 'Evet, sil' }).click()
  await expect(panel).toContainText('Geçmiş boş.')
  await expect.poll(recorded).toEqual([])
})

test('the UI can only name visits by id', async () => {
  await visit('/')
  await expect.poll(recorded).toHaveLength(1)
  expect(await ui.evaluate(() => window.teneke.historyOpen(9999, 'current'))).toBe(false)
  expect(await ui.evaluate(() => window.teneke.historyRemove(9999))).toBe(false)
  await expect(
    ui.evaluate(() => window.teneke.historyOpen('file:///C:/' as never, 'current'))
  ).rejects.toThrow()
  await expect(
    ui.evaluate(() => window.teneke.historyList('', { visitedAt: 1 } as never))
  ).rejects.toThrow()
  expect(await tabUrl(app)).toBe(`${site.origin}/`)
})
