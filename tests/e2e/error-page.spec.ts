import { expect, test } from '@playwright/test'
import {
  launchApp,
  startBadCertificateSite,
  startTestSite,
  tabUrl,
  typeAddress,
  uiPage
} from './helpers'

// A page that fails to load must show our own error page (drawn by the browser
// UI, not by the website) instead of a blank view, and recover on retry.
test('failed load shows the error page; retry and a new address recover', async () => {
  const live = await startTestSite()
  // A port nobody listens on: connection refused.
  const dead = await startTestSite()
  const deadOrigin = dead.origin
  await dead.close()

  const app = await launchApp()
  try {
    const ui = await uiPage(app)
    // The first tab shows the start page (UI over the page area); measure the
    // toolbar with a website on screen.
    await typeAddress(ui, `${live.origin}/`)
    await expect.poll(() => tabUrl(app)).toBe(`${live.origin}/`)
    await expect.poll(() => ui.evaluate(() => window.innerHeight)).toBeLessThan(200)
    const toolbarHeight = await ui.evaluate(() => window.innerHeight)

    await typeAddress(ui, `${deadOrigin}/`)
    const alert = ui.getByRole('alert')
    await expect(alert).toBeVisible()
    await expect(alert).toContainText('ERR_CONNECTION_REFUSED')
    await expect(alert).toContainText(deadOrigin.replace('http://', ''))
    // The UI view grew to cover the window below the toolbar.
    expect(await ui.evaluate(() => window.innerHeight)).toBeGreaterThan(toolbarHeight)

    // The load indicator next to the address bar turns red.
    const indicator = ui.getByRole('status')
    await expect(indicator).toHaveAttribute('data-tone', 'red')
    await expect(indicator).toHaveAccessibleName('Sayfa yüklenemedi')

    // Retry on a still-dead address keeps the error page.
    await alert.getByRole('button', { name: 'Tekrar dene' }).click()
    await expect(alert).toBeVisible()

    // Navigating somewhere that works clears it and restores the layout.
    await typeAddress(ui, `${live.origin}/`)
    await expect(alert).toBeHidden()
    await expect.poll(() => tabUrl(app)).toBe(`${live.origin}/`)
    await expect.poll(() => ui.evaluate(() => window.innerHeight)).toBe(toolbarHeight)
    // ...and the indicator is fully green once the page has loaded.
    await expect(indicator).toHaveAttribute('data-tone', 'green')
    await expect(indicator).toHaveAccessibleName('Sayfa yüklendi')
  } finally {
    await app.close().catch(() => undefined)
    await live.close()
  }
})

// Certificate problems: a red warning drawn by the browser, no way around it.
test('a bad certificate shows the security warning; the page never opens', async () => {
  const live = await startTestSite()
  const bad = await startBadCertificateSite()
  const app = await launchApp()
  try {
    const ui = await uiPage(app)
    await typeAddress(ui, `${live.origin}/`)
    await expect.poll(() => tabUrl(app)).toBe(`${live.origin}/`)

    await typeAddress(ui, `${bad.origin}/`)
    const warning = ui.getByRole('alert', { name: 'Güvenlik uyarısı' })
    await expect(warning).toBeVisible()
    await expect(warning).toContainText('Bağlantı güvenli değil')
    await expect(warning).toContainText('güvenilir bir kuruluş vermemiş')
    await expect(warning).toContainText(bad.origin.replace('https://', ''))
    await warning.getByText('Ayrıntılar').click()
    await expect(warning).toContainText('ERR_CERT_AUTHORITY_INVALID')
    // No request ever reached the site, and there is no "continue anyway".
    expect(bad.requests()).toBe(0)
    await expect(warning.getByRole('button')).toHaveText([
      'Güvenli sayfaya geri dön',
      'Tekrar dene'
    ])

    await warning.getByRole('button', { name: 'Tekrar dene' }).click()
    await expect(warning).toBeVisible()
    expect(bad.requests()).toBe(0)

    await warning.getByRole('button', { name: 'Güvenli sayfaya geri dön' }).click()
    await expect(warning).toBeHidden()
    await expect.poll(() => tabUrl(app)).toBe(`${live.origin}/`)
  } finally {
    await app.close().catch(() => undefined)
    await live.close()
    await bad.close()
  }
})
