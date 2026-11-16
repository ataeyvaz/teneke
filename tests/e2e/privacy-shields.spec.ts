// Privacy shields (owner decision 2026-11-16): tracking labels are removed
// from page addresses before the request leaves, and every request says
// "do not sell or share my data" (Sec-GPC: 1). Both can be turned off.
import { createServer, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test } from '@playwright/test'
import { launchApp, tabUrl, typeAddress, uiPage } from './helpers'

test('tracking labels are removed and GPC is sent; both follow the settings', async () => {
  const seen: { url: string; headers: IncomingHttpHeaders }[] = []
  const server = createServer((req, res) => {
    seen.push({ url: req.url ?? '/', headers: req.headers })
    if (req.url === '/favicon.ico') return void res.writeHead(404).end()
    res.writeHead(200, { 'Content-Type': 'text/html' }).end('<title>shield</title>ok')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`
  const pageRequests = (): typeof seen => seen.filter((r) => r.url.startsWith('/page'))

  const app = await launchApp()
  try {
    const ui = await uiPage(app)
    await typeAddress(ui, `${origin}/page?id=7&utm_source=mail&fbclid=abc&q=a%20b#top`)
    await expect.poll(() => tabUrl(app)).toBe(`${origin}/page?id=7&q=a%20b#top`)
    // The labelled address never reached the site.
    expect(pageRequests().map((r) => r.url)).toEqual(['/page?id=7&q=a%20b'])
    expect(pageRequests()[0]?.headers['sec-gpc']).toBe('1')

    // Turned off: the address stays as it is, no GPC header.
    await ui.evaluate(async () => {
      await window.teneke.setSetting('stripTrackingParams', false)
      await window.teneke.setSetting('globalPrivacyControl', false)
    })
    await typeAddress(ui, `${origin}/page2?utm_campaign=x`)
    await expect.poll(() => tabUrl(app)).toBe(`${origin}/page2?utm_campaign=x`)
    const last = pageRequests().at(-1)
    expect(last?.url).toBe('/page2?utm_campaign=x')
    expect(last?.headers['sec-gpc']).toBeUndefined()
  } finally {
    await app.close()
    server.close()
  }
})
