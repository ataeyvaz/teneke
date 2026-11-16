// Theme: Teneke's own interface turns light; websites are not touched.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { launchApp, uiPage } from './helpers'

let app: ElectronApplication
let ui: Page

test.beforeEach(async () => {
  app = await launchApp()
  ui = await uiPage(app)
})

test.afterEach(async () => {
  await app.close().catch(() => undefined)
})

/** Lightness of the toolbar background (0 black .. 1 white), read from the drawn colour. */
const toolbarLightness = (): Promise<number> =>
  ui.evaluate(() => {
    const canvas = new OffscreenCanvas(1, 1)
    const context = canvas.getContext('2d')
    if (!context) return -1
    const toolbar = document.querySelector('[aria-label="Adres çubuğu"]')?.closest('div')
    context.fillStyle = getComputedStyle(toolbar ?? document.body).backgroundColor
    context.fillRect(0, 0, 1, 1)
    const [r = 0, g = 0, b = 0] = context.getImageData(0, 0, 1, 1).data
    return (r + g + b) / (3 * 255)
  })

test('the theme setting turns the interface light and back; "follow Windows" works too', async () => {
  const html = ui.locator('html')
  await expect(html).toHaveAttribute('data-theme', 'dark')

  await ui.getByRole('button', { name: 'Ayarlar' }).click()
  // The radio is checked once main has stored the setting and sent it back
  // (a round trip), so click and wait instead of check(), which wants it at once.
  const light = ui.getByRole('radio', { name: 'Açık' })
  await light.click()
  await expect(light).toBeChecked()
  await expect(html).toHaveAttribute('data-theme', 'light')
  expect((await ui.evaluate(() => window.teneke.getSettings())).theme).toBe('light')
  await ui.getByRole('button', { name: 'Ayarları kapat' }).click()
  // The greys of the dark look are now light ones.
  expect(await toolbarLightness()).toBeGreaterThan(0.8)

  // "Windows'a uy": Chromium's own setting decides (forced dark here).
  await app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  await ui.evaluate(() => window.teneke.setSetting('theme', 'system'))
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'light'
  })
  await expect(html).toHaveAttribute('data-theme', 'light')

  await ui.evaluate(() => window.teneke.setSetting('theme', 'dark'))
  await expect(html).toHaveAttribute('data-theme', 'dark')
  expect(await toolbarLightness()).toBeLessThan(0.3)
})
