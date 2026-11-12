import { expect, test } from '@playwright/test'
import {
  launchApp,
  startBadCertificateSite,
  startTestSite,
  tabUrl,
  typeAddress,
  uiPage
} from './helpers'

/**
 * HTTPS-only mode, offline: Chromium's host resolver rules point made-up
 * names at local test servers. "nohttps.test-site.com" answers on http (80)
 * but nothing listens behind its https port (443); "badcert.test-site.com"
 * answers https with a self-signed certificate.
 */
test('http:// is upgraded; a site without HTTPS gets a warning and can be opened over HTTP', async () => {
  const site = await startTestSite()
  const closed = await startTestSite()
  const closedPort = new URL(closed.origin).port
  await closed.close()
  const bad = await startBadCertificateSite()
  const port = new URL(site.origin).port
  const badPort = new URL(bad.origin).port
  const rules = [
    `MAP nohttps.test-site.com:80 127.0.0.1:${port}`,
    `MAP nohttps.test-site.com:443 127.0.0.1:${closedPort}`,
    `MAP plain.test-site.com:80 127.0.0.1:${port}`,
    `MAP badcert.test-site.com:443 127.0.0.1:${badPort}`
  ].join(',')
  const app = await launchApp({ args: [`--host-resolver-rules=${rules}`] })
  try {
    const ui = await uiPage(app)
    const warning = ui.getByRole('alert', { name: 'Güvensiz bağlantı uyarısı' })

    await typeAddress(ui, 'http://nohttps.test-site.com/')
    await expect(warning).toBeVisible()
    await expect(warning).toContainText('nohttps.test-site.com')
    await expect(warning).toContainText('güvenli bağlantı sunmuyor')
    // The upgrade was tried: the failed address is the https:// one.
    expect(await tabUrl(app)).not.toBe('http://nohttps.test-site.com/')

    await warning.getByRole('button', { name: 'Güvensiz bağlantıyla devam et (HTTP)' }).click()
    await expect(warning).toBeHidden()
    await expect.poll(() => tabUrl(app)).toBe('http://nohttps.test-site.com/')
    // The site stays allowed over HTTP for the rest of the run.
    await typeAddress(ui, 'http://nohttps.test-site.com/second')
    await expect.poll(() => tabUrl(app)).toBe('http://nohttps.test-site.com/second')
    await expect(warning).toBeHidden()

    // A certificate problem after an upgrade also offers HTTP (it was http).
    await typeAddress(ui, 'http://badcert.test-site.com/')
    await expect(warning).toBeVisible()
    await warning.getByText('Ayrıntılar').click()
    await expect(warning).toContainText('ERR_CERT_')
    expect(bad.requests()).toBe(0)

    // The UI cannot pick the address: with no failed upgrade, nothing happens.
    await typeAddress(ui, `${site.origin}/`)
    await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/`)
    expect(await ui.evaluate(() => window.teneke.continueOverHttp())).toBe(false)
    await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/`)

    // Setting off: http:// opens as it is.
    expect(await ui.evaluate(() => window.teneke.setSetting('httpsOnly', false))).toBe(true)
    await typeAddress(ui, 'http://plain.test-site.com/')
    await expect.poll(() => tabUrl(app)).toBe('http://plain.test-site.com/')
    await expect(warning).toBeHidden()
  } finally {
    await app.close().catch(() => undefined)
    await site.close()
    await bad.close()
  }
})

test('local addresses (IP, port numbers) are never upgraded', async () => {
  const site = await startTestSite()
  const app = await launchApp()
  try {
    const ui = await uiPage(app)
    await typeAddress(ui, `${site.origin}/second`)
    await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/second`)
    expect(site.origin.startsWith('http://127.0.0.1:')).toBe(true)
  } finally {
    await app.close().catch(() => undefined)
    await site.close()
  }
})
