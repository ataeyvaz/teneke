// Passkey (WebAuthn) flow on a real site inside the real app (needs internet).
// Windows Hello itself cannot be automated (it needs the owner's finger), so
// Chromium's virtual authenticator stands in for it: this checks everything
// around it — the site's requests, cookies, our request pipeline and blocker.
import { expect, test } from '@playwright/test'
import { launchApp, pageAt, typeAddress, uiPage } from '../e2e/helpers'

test('webauthn.io: register and authenticate with a virtual authenticator', async () => {
  test.setTimeout(120_000)
  const app = await launchApp({ onlineFilterLists: true })
  try {
    const ui = await uiPage(app)
    await typeAddress(ui, 'https://webauthn.io/')
    const page = await pageAt(app, 'https://webauthn.io/')
    const log: string[] = []
    page.on('console', (message) => log.push(`console.${message.type()}: ${message.text()}`))
    page.on('pageerror', (error) => log.push(`pageerror: ${error.message}`))
    page.on('requestfailed', (request) =>
      log.push(`FAILED ${request.method()} ${request.url()} ${request.failure()?.errorText ?? ''}`)
    )
    page.on('response', (response) => {
      const request = response.request()
      if (request.method() !== 'GET') {
        log.push(`${String(response.status())} ${request.method()} ${response.url()}`)
      }
    })

    const cdp = await page.context().newCDPSession(page)
    await cdp.send('WebAuthn.enable')
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true
      }
    })

    const name = `teneke-test-${String(Date.now())}`
    await page.getByRole('textbox').first().fill(name)
    await page.getByRole('button', { name: 'Register' }).click()
    await page.waitForTimeout(6000)
    log.push(`after register: ${(await page.locator('.alert').allInnerTexts()).join(' | ')}`)
    await page.getByRole('button', { name: 'Authenticate' }).click()
    await page.waitForTimeout(6000)
    log.push(`after authenticate: ${(await page.locator('.alert').allInnerTexts()).join(' | ')}`)
    log.push(`final url: ${page.url()}`)
    console.log(log.join('\n'))
    expect(log.join('\n')).toMatch(/after register: .*success/i)
  } finally {
    await app.close()
  }
})
