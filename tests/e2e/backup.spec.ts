// The moving / backup file (owner request 2026-11-17): made from the
// settings panel, locked with a password, restored by adding what is missing.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { launchApp, uiPage } from './helpers'

const BACKUP = 'yedek dosyası şifresi 1'

test('a backup is saved locked and restored with its password', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'teneke-backup-'))
  const file = join(folder, 'Teneke-yedek.teneke')
  const app = await launchApp()
  try {
    const ui = await uiPage(app)
    // The OS file dialogs answer with the test folder.
    await app.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = () =>
        Promise.resolve({
          canceled: false,
          filePath: path
        })
      dialog.showOpenDialog = () =>
        Promise.resolve({
          canceled: false,
          filePaths: [path]
        })
    }, file)
    await ui.evaluate(() => window.teneke.setSetting('theme', 'light'))

    await ui.getByRole('button', { name: 'Ayarlar', exact: true }).click()
    const create = ui.getByRole('form', { name: 'Yedek dosyası oluştur' })
    await create.scrollIntoViewIfNeeded()
    await create.getByLabel('Yedek şifresi', { exact: true }).fill(BACKUP)
    await create.getByLabel('Yedek şifresi (tekrar)').fill(BACKUP)
    await create.getByRole('button', { name: 'Yedek dosyasını kaydet…' }).click()
    await expect(create.getByRole('status')).toContainText('Kaydedildi: Teneke-yedek.teneke')
    expect(existsSync(file)).toBe(true)
    expect(readFileSync(file, 'utf8')).not.toContain('light')

    await ui.evaluate(() => window.teneke.setSetting('theme', 'dark'))
    const restore = ui.getByRole('form', { name: 'Yedekten geri yükle' })
    await restore.getByLabel('Yedeğin şifresi').fill('yanlış yanlış yanlış')
    await restore.getByRole('button', { name: 'Yedek dosyasını seç…' }).click()
    await expect(restore.getByRole('alert')).toHaveText('Yedek şifresi yanlış.')
    await restore.getByLabel('Yedeğin şifresi').fill(BACKUP)
    await restore.getByRole('button', { name: 'Yedek dosyasını seç…' }).click()
    await expect(restore.getByRole('status')).toContainText('Geri yüklendi')
    expect((await ui.evaluate(() => window.teneke.getSettings())).theme).toBe('light')
  } finally {
    await app.close().catch(() => undefined)
    rmSync(folder, { recursive: true, force: true })
  }
})
