// Password manager (owner decisions 2026-11-17): a login is offered for
// saving, filled in automatically next time, the master password is asked in
// the toolbar while the vault is locked, and the saved list asks for it again.
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import {
  launchApp,
  pageAt,
  sendInput,
  startTestSite,
  tabUrl,
  typeAddress,
  uiPage,
  type TestSite
} from './helpers'

const MASTER = 'uzun ana şifre 2026!'
/** A real Enter: the char event is what submits a form. */
const ENTER = [
  { type: 'keyDown', keyCode: 'Return' },
  { type: 'char', keyCode: String.fromCharCode(13) },
  { type: 'keyUp', keyCode: 'Return' }
]

let site: TestSite
let app: ElectronApplication
let ui: Page
let loginUrl: string

test.beforeEach(async () => {
  site = await startTestSite()
  loginUrl = `${site.origin}/login`
  app = await launchApp()
  ui = await uiPage(app)
})

test.afterEach(async () => {
  await app.close().catch(() => undefined)
  await site.close()
})

async function openLogin(): Promise<Page> {
  await typeAddress(ui, loginUrl)
  await expect.poll(() => tabUrl(app)).toBe(loginUrl)
  return pageAt(app, loginUrl)
}

async function logIn(user: string, password: string): Promise<void> {
  const page = await openLogin()
  await page.fill('#user', user)
  await page.fill('#pass', password)
  await page.focus('#pass')
  await sendInput(app, loginUrl, ENTER)
  await expect.poll(() => tabUrl(app)).toContain('/second')
}

/** The login fields as the page sees them. */
const fields = (page: Page): Promise<[string, string]> =>
  page.evaluate(() => [
    (document.getElementById('user') as HTMLInputElement).value,
    (document.getElementById('pass') as HTMLInputElement).value
  ])

test('a login is offered for saving, then filled in by itself (no clipboard)', async () => {
  expect((await ui.evaluate((m) => window.teneke.vaultSetup(m), MASTER)).ok).toBe(true)
  const offer = ui.getByRole('group', { name: 'Şifre kaydetme önerisi' })

  await logIn('ata', 'site-sifresi-1')
  await expect(offer).toContainText('ata')
  await expect(offer).toContainText('kaydedilsin mi?')
  await offer.getByRole('button', { name: 'Kaydet' }).click()
  await expect(offer).toHaveCount(0)

  // Next visit: filled without asking, and the page's own scripts see it.
  const page = await openLogin()
  await expect.poll(() => fields(page)).toEqual(['ata', 'site-sifresi-1'])
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).not.toContain(
    'site-sifresi-1'
  )

  // The same login again: nothing to ask. A new password: "update?".
  await logIn('ata', 'site-sifresi-1')
  await expect(offer).toHaveCount(0)
  const again = await openLogin()
  await expect.poll(() => fields(again)).toEqual(['ata', 'site-sifresi-1'])
  await again.fill('#pass', 'yeni-sifre-2')
  await again.focus('#pass')
  await sendInput(app, loginUrl, ENTER)
  await expect(offer).toContainText('güncellensin mi?')
  await offer.getByRole('button', { name: 'Güncelle' }).click()
  const third = await openLogin()
  await expect.poll(() => fields(third)).toEqual(['ata', 'yeni-sifre-2'])
})

test('locked vault: the toolbar asks for the master password, then fills', async () => {
  await ui.evaluate((m) => window.teneke.vaultSetup(m), MASTER)
  await logIn('ata', 'p-1')
  await ui
    .getByRole('group', { name: 'Şifre kaydetme önerisi' })
    .getByRole('button', { name: 'Kaydet' })
    .click()
  await ui.evaluate(() => window.teneke.vaultLock())

  const page = await openLogin()
  const bar = ui.getByRole('group', { name: 'Kayıtlı şifreyi doldur' })
  await expect(bar).toBeVisible()
  expect(await fields(page)).toEqual(['', ''])
  await bar.getByLabel('Ana şifre').fill('yanlış şifre yanlış')
  await bar.getByRole('button', { name: 'Aç' }).click()
  await expect(bar.getByRole('alert')).toHaveText('Yanlış şifre')
  await bar.getByLabel('Ana şifre').fill(MASTER)
  await bar.getByRole('button', { name: 'Aç' }).click()
  await expect(bar).toHaveCount(0)
  await expect.poll(() => fields(page)).toEqual(['ata', 'p-1'])
})

test('logins saved while locked are kept; "Asla" never asks again for the site', async () => {
  await ui.evaluate((m) => window.teneke.vaultSetup(m), MASTER)
  await ui.evaluate(() => window.teneke.vaultLock())
  const offer = ui.getByRole('group', { name: 'Şifre kaydetme önerisi' })
  await logIn('veli', 'kilitliyken')
  await offer.getByRole('button', { name: 'Kaydet' }).click()
  expect((await ui.evaluate((m) => window.teneke.vaultUnlock(m), MASTER)).ok).toBe(true)
  const page = await openLogin()
  await expect.poll(() => fields(page)).toEqual(['veli', 'kilitliyken'])

  await ui.evaluate(() => window.teneke.vaultReset('SIL'))
  await ui.evaluate((m) => window.teneke.vaultSetup(m), MASTER)
  await logIn('veli', 'x1')
  await offer.getByRole('button', { name: 'Asla' }).click()
  await logIn('veli', 'x2')
  await expect(offer).toHaveCount(0)
})

test('settings: create the vault, recovery code once, the list asks again', async () => {
  await ui.getByRole('button', { name: 'Ayarlar', exact: true }).click()
  const section = ui.locator('#settings-passwords')
  await section.getByLabel('Ana şifre', { exact: true }).fill(MASTER)
  await section.getByLabel('Ana şifre (tekrar)').fill(MASTER)
  await section.getByRole('button', { name: 'Kasayı oluştur' }).click()
  const code = section.getByLabel('Kurtarma kodu')
  await expect(code).toHaveText(/^([0-9A-Z]{4}-){6}[0-9A-Z]{2}$/)
  const recovery = (await code.textContent()) ?? ''
  await expect(section.getByRole('button', { name: 'Tamam' })).toBeDisabled()
  await section.getByLabel('Kodu bir yere yazdım').check()
  await section.getByRole('button', { name: 'Tamam' }).click()

  // A saved login, then the list: the master password is asked though the vault is open.
  expect(await ui.evaluate(() => window.teneke.vaultState())).toBe('unlocked')
  // Close the settings (they cover the page area) and log in.
  await ui.getByRole('button', { name: 'Ayarlar', exact: true }).click()
  await logIn('ata', 'gizli-1')
  await ui
    .getByRole('group', { name: 'Şifre kaydetme önerisi' })
    .getByRole('button', { name: 'Kaydet' })
    .click()
  await ui.getByRole('button', { name: 'Ayarlar', exact: true }).click()
  await section.getByRole('button', { name: 'Kayıtlı şifreleri göster' }).click()
  await section.getByLabel('Ana şifre').fill('yanlış yanlış yanlış')
  await section.getByRole('button', { name: 'Listeyi aç' }).click()
  await expect(section.getByRole('alert')).toContainText('Yanlış şifre')
  await section.getByLabel('Ana şifre').fill(MASTER)
  await section.getByRole('button', { name: 'Listeyi aç' }).click()
  const list = section.getByRole('list', { name: 'Kayıtlı şifreler' })
  await expect(list).toContainText('ata')
  await expect(list).not.toContainText('gizli-1')
  await expect(list.getByRole('button', { name: /kopyala/i })).toHaveCount(0)
  await list.getByRole('button', { name: 'Göster' }).click()
  await expect(list).toContainText('gizli-1')

  // Without an open list, main refuses (another window, or after closing).
  await section.getByRole('button', { name: 'Listeyi kapat' }).click()
  expect(await ui.evaluate(() => window.teneke.passwordReveal(1))).toBeNull()

  // The recovery code opens it with a new master password.
  await ui.evaluate(() => window.teneke.vaultLock())
  const result = await ui.evaluate(
    (code) => window.teneke.vaultRecover(code, 'yepyeni ana şifre 77'),
    recovery
  )
  expect(result.ok).toBe(true)
})
