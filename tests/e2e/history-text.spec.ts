// Searching the history by page text (owner request 2026-11-17).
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

test('visited pages are found by their text; login pages are never kept', async () => {
  const site = await startTestSite()
  // A site name (addresses without one, like 127.0.0.1, are never kept).
  const app = await launchApp({
    args: ['--host-resolver-rules=MAP rehber.test-site.com 127.0.0.1']
  })
  const origin = `http://rehber.test-site.com:${new URL(site.origin).port}`
  try {
    const ui = await uiPage(app)
    await ui.evaluate(() => window.teneke.setSetting('httpsOnly', false))
    for (const path of ['/login-article', '/article']) {
      await typeAddress(ui, `${origin}${path}`)
      await expect.poll(() => tabUrl(app)).toBe(`${origin}${path}`)
    }
    const search = (): Promise<string[]> =>
      ui
        .evaluate(() => window.teneke.historySearchText('petek basinc'))
        .then((found) => found.map((match) => new URL(match.url).pathname))
    // Read a moment after loading.
    await expect.poll(search, { timeout: 10_000 }).toEqual(['/article'])

    // The history panel shows it with the words around the match.
    await sendInput(app, `${origin}/article`, keyPress('H', ['control']))
    const panel = ui.getByRole('dialog', { name: 'Geçmiş' })
    await panel.getByLabel('Geçmişte ara').fill('petek')
    const found = panel.getByRole('region', { name: 'Sayfa yazısında bulunanlar' })
    await expect(found).toContainText('Kombi rehberi')
    await expect(found).toContainText('Petek temizliği')

    // Deleting the history deletes the text too.
    await ui.evaluate(() => window.teneke.historyClear())
    expect(await search()).toEqual([])
  } finally {
    await app.close().catch(() => undefined)
    await site.close()
  }
})
