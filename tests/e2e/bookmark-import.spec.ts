// Bookmarks from Chrome (owner decision 2026-11-17): taken from Chrome's file
// on this computer with their folders, then followed on every start.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import {
  keyPress,
  launchApp,
  sendInput,
  startTestSite,
  tabUrl,
  typeAddress,
  uiPage
} from './helpers'

const chromeFile = (bar: unknown[]): string =>
  JSON.stringify({
    version: 1,
    roots: {
      bookmark_bar: { type: 'folder', name: 'Yer işaretleri çubuğu', children: bar },
      other: { type: 'folder', name: 'Diğer', children: [] },
      synced: { type: 'folder', name: 'Mobil', children: [] }
    }
  })

test('bookmarks are taken from Chrome with folders, and new ones follow on the next start', async () => {
  const site = await startTestSite()
  const localAppData = mkdtempSync(join(tmpdir(), 'teneke-chrome-'))
  const profile = mkdtempSync(join(tmpdir(), 'teneke-e2e-'))
  const chromeDir = join(localAppData, 'Google', 'Chrome', 'User Data', 'Default')
  mkdirSync(chromeDir, { recursive: true })
  const write = (bar: unknown[]): void => {
    writeFileSync(join(chromeDir, 'Bookmarks'), chromeFile(bar), 'utf8')
  }
  const second = { type: 'url', name: 'İkinci', url: `${site.origin}/second`, guid: 'g1' }
  const work = {
    type: 'folder',
    name: 'İş',
    children: [{ type: 'url', name: 'Uzun', url: `${site.origin}/tall`, guid: 'g2' }]
  }
  write([second, work])
  const env = { LOCALAPPDATA: localAppData }
  try {
    let app = await launchApp({ env, profile })
    let ui = await uiPage(app)
    await typeAddress(ui, `${site.origin}/second`)
    await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/second`)
    await sendInput(app, `${site.origin}/second`, keyPress('O', ['control', 'shift']))
    const panel = ui.getByRole('dialog', { name: 'Yer imleri' })
    await expect(panel).toBeVisible()
    const follow = panel.getByRole('checkbox')
    await expect(follow).not.toBeChecked()

    await panel.getByRole('button', { name: 'Chrome’dan al' }).click()
    await expect(panel.getByRole('status')).toHaveText('2 yer imi eklendi.')
    // Taken once: Teneke follows Chrome from now on.
    await expect(follow).toBeChecked()
    await expect(panel.getByText('📁 İş')).toBeVisible()
    await panel.getByRole('button', { name: 'Chrome’dan al' }).click()
    await expect(panel.getByRole('status')).toHaveText('Yeni yer imi yok; hepsi zaten burada.')
    const stored = (): Promise<{ url: string; folder: string[] }[]> =>
      ui.evaluate(async () =>
        (await window.teneke.bookmarksList()).map(({ url, folder }) => ({ url, folder }))
      )
    expect(await stored()).toEqual([
      { url: `${site.origin}/second`, folder: [] },
      { url: `${site.origin}/tall`, folder: ['İş'] }
    ])
    await app.close()

    // Chrome got a new bookmark (e.g. from the phone): the next start takes it.
    write([second, work, { type: 'url', name: 'Yeni', url: `${site.origin}/form`, guid: 'g3' }])
    app = await launchApp({ env, profile })
    ui = await uiPage(app)
    await expect
      .poll(async () => (await stored()).map((entry) => entry.url), { timeout: 15_000 })
      .toContain(`${site.origin}/form`)
    // The bar shows the top folder as one button.
    await ui.evaluate(() => window.teneke.setSetting('bookmarkBar', 'always'))
    await expect(
      ui.getByRole('navigation', { name: 'Yer imi çubuğu' }).getByRole('button', { name: '📁 İş' })
    ).toBeVisible()
    await app.close()
  } finally {
    await site.close()
    rmSync(localAppData, { recursive: true, force: true })
    rmSync(profile, { recursive: true, force: true })
  }
})
