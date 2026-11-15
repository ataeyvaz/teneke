// The whole translation path inside the real app (needs internet): a fresh
// profile downloads the English->Turkish models through the browser's own
// network stack, then translates a local English page with the real engine.
// (Found 2026-11-13: Mozilla's CDN refused the browser's user agent; the
// Node-only test above could not see that.)
import { expect, test } from '@playwright/test'
import { contentPage, launchApp, startTestSite, tabUrl, typeAddress, uiPage } from '../e2e/helpers'

test('first translation downloads the models in the app and translates', async () => {
  test.setTimeout(600_000)
  const site = await startTestSite()
  const app = await launchApp({ onlineFilterLists: true })
  try {
    const ui = await uiPage(app)
    await typeAddress(ui, `${site.origin}/english`)
    await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/english`)
    const button = ui.getByRole('button', { name: /^(Çevir|Orijinali göster|Çeviri olmadı)/ })
    await expect(button).toHaveText('Çevir')
    await button.click()
    await expect(button).toHaveText('Orijinali göster', { timeout: 540_000 })
    const page = await contentPage(app)
    await expect(page.locator('h1')).toHaveText(/hoş geldiniz/i)
  } finally {
    await app.close()
    await site.close()
  }
})
