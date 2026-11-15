// The "Güncelleme hazır" toolbar mark. The real download from GitHub is
// checked by hand with two published versions; here a stand-in engine
// reports a downloaded update.
import { expect, test } from '@playwright/test'
import { launchApp, uiPage } from './helpers'

test('no mark without an update', async () => {
  const app = await launchApp()
  try {
    const ui = await uiPage(app)
    await ui.getByLabel('Adres çubuğu').waitFor()
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await expect(ui.getByRole('button', { name: 'Güncelleme hazır' })).toBeHidden()
    expect(await ui.evaluate(() => window.teneke.installUpdate())).toBe(false)
  } finally {
    await app.close()
  }
})

test('a downloaded update shows the mark; a click installs it', async () => {
  const app = await launchApp({ env: { TENEKE_E2E_UPDATE_READY: '9.9.9' } })
  let installed = false
  app.process().stdout?.on('data', (chunk: Buffer) => {
    if (chunk.toString().includes('E2E_UPDATE_INSTALL')) installed = true
  })
  try {
    const ui = await uiPage(app)
    const mark = ui.getByRole('button', { name: 'Güncelleme hazır' })
    await expect(mark).toBeVisible({ timeout: 10_000 })
    await expect(mark).toHaveAttribute('title', /Teneke 9\.9\.9 indirildi/)
    await mark.click()
    await expect.poll(() => installed).toBe(true)
  } finally {
    await app.close()
  }
})
