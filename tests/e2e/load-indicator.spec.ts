// Load indicator: a web app that loads its content after "loaded" is not
// shown as finished (green) until its requests have gone quiet.
import { expect, test } from '@playwright/test'
import { launchApp, pageAt, startTestSite, typeAddress, uiPage } from './helpers'

test('green only after a web app has fetched its content', async () => {
  const site = await startTestSite()
  const app = await launchApp()
  try {
    const ui = await uiPage(app)
    const indicator = ui.getByRole('status')
    await typeAddress(ui, `${site.origin}/web-app`)
    const page = await pageAt(app, `${site.origin}/web-app`)
    // Chromium already said "loaded"; the page's own request is still out.
    await expect(page.locator('#app')).toHaveText('loading')
    await expect(indicator).toHaveAttribute('data-tone', 'lightGreen')
    // The content arrives (2 s), the requests go quiet, then green.
    await expect(page.locator('#app')).toHaveText('ready', { timeout: 5000 })
    await expect(indicator).toHaveAttribute('data-tone', 'green', { timeout: 5000 })
    await expect(indicator).toHaveAccessibleName('Sayfa yüklendi')
  } finally {
    await app.close().catch(() => undefined)
    await site.close()
  }
})
