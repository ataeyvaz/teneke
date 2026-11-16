// Reading list: save the active page, open it from the list (marks it read),
// mark unread, remove, clear the read ones; it survives a restart.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { launchApp, startTestSite, tabUrl, typeAddress, uiPage, type TestSite } from './helpers'

let app: ElectronApplication
let site: TestSite
let ui: Page
let profile: string

test.beforeEach(async () => {
  site = await startTestSite()
  profile = mkdtempSync(join(tmpdir(), 'teneke-reading-'))
})

test.afterEach(async () => {
  await app.close().catch(() => undefined)
  await site.close()
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
})

async function visit(path: string): Promise<void> {
  await typeAddress(ui, `${site.origin}${path}`)
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}${path}`)
}

test('save pages, open one (read), mark unread, remove; the list stays after a restart', async () => {
  app = await launchApp({ profile })
  ui = await uiPage(app)
  const button = ui.getByRole('button', { name: 'Okuma listesi' })
  const panel = ui.getByRole('dialog', { name: 'Okuma listesi' })
  const add = panel.getByRole('button', { name: '+ Bu sayfayı ekle' })
  const unread = panel.getByRole('list', { name: 'Okunacak sayfalar' })

  // The start page cannot be saved.
  await button.click()
  await expect(add).toBeDisabled()
  await panel.press('Escape')

  await visit('/')
  await button.click()
  await add.click()
  await expect(unread).toContainText('Teneke Test Page')
  await expect(add).toBeDisabled()
  await panel.press('Escape')

  await visit('/second')
  await button.click()
  await add.click()
  await expect(unread.getByRole('listitem')).toHaveCount(2)
  // Newest first.
  await expect(unread.getByRole('listitem').first()).toContainText('Second Page')
  await expect(ui.getByTestId('reading-count')).toHaveText('2')

  // Opening from the list loads it and marks it read.
  await unread.getByRole('button', { name: /^Teneke Test Page 127/ }).click()
  await expect(panel).toBeHidden()
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/`)
  await expect(ui.getByTestId('reading-count')).toHaveText('1')
  await button.click()
  await panel.getByRole('tab', { name: /Okunanlar \(1\)/ }).click()
  const read = panel.getByRole('list', { name: 'Okunan sayfalar' })
  await expect(read).toContainText('Teneke Test Page')
  // Back to unread.
  await read.getByRole('button', { name: 'Teneke Test Page: okunmadı yap' }).click()
  await expect(panel.getByRole('tab', { name: /Okunacaklar \(2\)/ })).toBeVisible()

  // Remove one.
  await panel.getByRole('tab', { name: /Okunacaklar/ }).click()
  await unread.getByRole('button', { name: 'Second Page: listeden çıkar' }).click()
  await expect(unread.getByRole('listitem')).toHaveCount(1)

  // Kept after a restart.
  await app.close()
  app = await launchApp({ profile })
  ui = await uiPage(app)
  await expect(ui.getByTestId('reading-count')).toHaveText('1')
  await ui.getByRole('button', { name: 'Okuma listesi' }).click()
  await expect(
    ui
      .getByRole('dialog', { name: 'Okuma listesi' })
      .getByRole('list', { name: 'Okunacak sayfalar' })
  ).toContainText('Teneke Test Page')
})

test('the reading list IPC accepts ids only and never an address', async () => {
  app = await launchApp()
  ui = await uiPage(app)
  // Wrong types are sent on purpose: the main process must refuse them.
  const results = await ui.evaluate(async () => {
    const api = window.teneke
    const outcome = async (call: () => Promise<unknown>): Promise<string> => {
      try {
        return JSON.stringify(await call())
      } catch {
        return 'rejected'
      }
    }
    return [
      await outcome(() => api.readingOpen('https://evil.example/' as unknown as number, 'current')),
      await outcome(() => api.readingSetRead(1, 'yes' as unknown as boolean)),
      await outcome(() => api.readingRemove(-1)),
      await outcome(() => api.readingOpen(424242, 'current'))
    ]
  })
  expect(results).toEqual(['rejected', 'rejected', 'rejected', 'false'])
})
