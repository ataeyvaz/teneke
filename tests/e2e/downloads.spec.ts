import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { launchApp, startTestSite, typeAddress, uiPage, type TestSite } from './helpers'

let site: TestSite
let app: ElectronApplication
let ui: Page
let folder: string

test.beforeEach(async () => {
  site = await startTestSite()
  app = await launchApp()
  ui = await uiPage(app)
  folder = mkdtempSync(join(tmpdir(), 'teneke-downloads-'))
  // Stand-in for the OS folder dialog: downloads go to `folder`.
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [chosen] })
  }, folder)
  await ui.evaluate(() => window.teneke.chooseDownloadDirectory())
})

test.afterEach(async () => {
  await app.close().catch(() => undefined)
  await site.close()
  rmSync(folder, { recursive: true, force: true })
})

/** Replaces the Keep / Delete question: records it and answers `button`. */
async function answerQuestions(button: 'Sil' | 'Tut'): Promise<void> {
  await app.evaluate(({ dialog }, button) => {
    const asked: string[] = []
    ;(globalThis as { __asked?: string[] }).__asked = asked
    dialog.showMessageBox = (...args: unknown[]) => {
      const options = args[args.length - 1] as Electron.MessageBoxOptions
      asked.push(`${options.message}\n${options.detail ?? ''}`)
      return Promise.resolve({
        response: (options.buttons ?? []).indexOf(button),
        checkboxChecked: false
      })
    }
  }, button)
}

const asked = (): Promise<string[]> =>
  app.evaluate(() => (globalThis as { __asked?: string[] }).__asked ?? [])

const pendingDirectory = async (): Promise<string> =>
  join(await app.evaluate(({ app }) => app.getPath('userData')), 'Pending Downloads')

test('a program download waits for the question; "Sil" deletes it', async () => {
  await answerQuestions('Sil')
  await typeAddress(ui, `${site.origin}/setup.exe`)
  await expect.poll(asked).toHaveLength(1)
  const [question] = await asked()
  expect(question).toContain('"setup.exe" bir program dosyası.')
  expect(question).toContain(`Kaynak: ${new URL(site.origin).host}`)

  const pending = await pendingDirectory()
  await expect.poll(() => (existsSync(pending) ? readdirSync(pending) : [])).toEqual([])
  expect(readdirSync(folder)).toEqual([])
})

test('"Tut" moves the program into the download folder', async () => {
  await answerQuestions('Tut')
  await typeAddress(ui, `${site.origin}/setup.exe`)
  await expect.poll(() => readdirSync(folder)).toEqual(['setup.exe'])
  expect(readFileSync(join(folder, 'setup.exe'), 'utf8')).toBe('teneke e2e program')
  expect(await asked()).toHaveLength(1)
})

test('ordinary files are saved without a question', async () => {
  await answerQuestions('Sil')
  await typeAddress(ui, `${site.origin}/download.txt`)
  await expect.poll(() => readdirSync(folder)).toEqual(['teneke-indirme.txt'])
  expect(await asked()).toEqual([])
})

/** Replaces shell.openPath / showItemInFolder: records what would be opened. */
async function recordShell(): Promise<void> {
  await app.evaluate(({ shell }) => {
    const calls: string[] = []
    ;(globalThis as { __shell?: string[] }).__shell = calls
    shell.openPath = (path: string) => {
      calls.push(`open:${path}`)
      return Promise.resolve('')
    }
    shell.showItemInFolder = (path: string) => {
      calls.push(`show:${path}`)
    }
  })
}

const shellCalls = (): Promise<string[]> =>
  app.evaluate(() => (globalThis as { __shell?: string[] }).__shell ?? [])

const statusOf = (name: string): Promise<string> =>
  ui.getByRole('listitem', { name }).getByTestId('download-status').innerText()

test('the panel shows size, percentage, speed and times; pause, resume, open, show', async () => {
  await recordShell()
  await typeAddress(ui, `${site.origin}/slow.bin`)
  // Progress is visible in the toolbar without opening the panel.
  await expect(ui.getByRole('button', { name: 'İndirmeler' })).toHaveAttribute(
    'title',
    /İndirmeler: 1 dosya iniyor/
  )
  await ui.getByRole('button', { name: 'İndirmeler' }).click()
  const row = ui.getByRole('listitem', { name: 'slow.bin' })
  await expect(row).toBeVisible()
  await expect.poll(() => statusOf('slow.bin')).toMatch(/^%\d+ · .* \/ 2 MB · .*geçen \d+ sn$/)
  await expect(row.getByText(new URL(site.origin).host)).toBeVisible()

  await row.getByRole('button', { name: 'Duraklat' }).click()
  await expect.poll(() => statusOf('slow.bin')).toMatch(/Duraklatıldı/)
  await row.getByRole('button', { name: 'Devam' }).click()
  await expect
    .poll(() => statusOf('slow.bin'), { timeout: 15_000 })
    .toMatch(/^Tamamlandı · 2 MB · .* sürdü$/)
  expect(readdirSync(folder)).toEqual(['slow.bin'])

  await row.getByRole('button', { name: 'Aç' }).click()
  await row.getByRole('button', { name: 'Klasörde göster' }).click()
  const file = join(folder, 'slow.bin')
  await expect.poll(shellCalls).toEqual([`open:${file}`, `show:${file}`])

  // Removing from the list keeps the file.
  await row.getByRole('button', { name: 'slow.bin listeden kaldır' }).click()
  await expect(row).toHaveCount(0)
  expect(readdirSync(folder)).toEqual(['slow.bin'])
  // Esc closes the panel; the page is back.
  await ui.keyboard.press('Escape')
  await expect(ui.getByRole('dialog', { name: 'İndirmeler' })).toHaveCount(0)
})

test('cancel stops the download and leaves no file', async () => {
  await typeAddress(ui, `${site.origin}/slow.bin`)
  await ui.getByRole('button', { name: 'İndirmeler' }).click()
  const row = ui.getByRole('listitem', { name: 'slow.bin' })
  await row.getByRole('button', { name: 'İptal' }).click()
  await expect.poll(() => statusOf('slow.bin')).toBe('İptal edildi')
  await expect.poll(() => readdirSync(folder)).toEqual([])
  await expect(row.getByRole('button', { name: 'Aç' })).toHaveCount(0)
})

test('a kept program file is listed as such and can be opened (the user decides)', async () => {
  await recordShell()
  await answerQuestions('Tut')
  await typeAddress(ui, `${site.origin}/setup.exe`)
  await expect.poll(() => readdirSync(folder)).toEqual(['setup.exe'])
  await ui.getByRole('button', { name: 'İndirmeler' }).click()
  const row = ui.getByRole('listitem', { name: 'setup.exe' })
  await expect(row.getByText('Program dosyası')).toBeVisible()
  await row.getByRole('button', { name: 'Aç' }).click()
  await expect.poll(shellCalls).toEqual([`open:${join(folder, 'setup.exe')}`])
})

test('download IPC takes only an id: paths and unknown ids are refused', async () => {
  await recordShell()
  const results = await ui.evaluate(() => {
    const out = (call: Promise<boolean>): Promise<string> =>
      call.then(
        (done) => (done ? 'done' : 'refused'),
        () => 'rejected'
      )
    const act = window.teneke.downloadAction as (...args: unknown[]) => Promise<boolean>
    return Promise.all([
      out(act('open', 'C:\\Windows\\System32\\cmd.exe')),
      out(act('run', 1)),
      out(act('open', -1)),
      out(window.teneke.downloadAction('open', 999))
    ])
  })
  expect(results).toEqual(['rejected', 'rejected', 'rejected', 'refused'])
  expect(await shellCalls()).toEqual([])
})

test('downloaded files carry the "from the internet" mark for Windows and antivirus', async () => {
  await typeAddress(ui, `${site.origin}/download.txt`)
  await expect.poll(() => readdirSync(folder)).toEqual(['teneke-indirme.txt'])
  const mark = join(folder, 'teneke-indirme.txt:Zone.Identifier')
  await expect.poll(() => existsSync(mark)).toBe(true)
  expect(readFileSync(mark, 'utf8')).toMatch(/ZoneId=\d/)
})

// "Hızlı indirme" (parallel connections) applies at the next start.
test('fast download: off, one connection; on after a restart, several pieces at once', async () => {
  test.setTimeout(90_000)
  const profile = mkdtempSync(join(tmpdir(), 'teneke-parallel-'))
  const run = async (): Promise<void> => {
    await app.close()
    app = await launchApp({ profile })
    ui = await uiPage(app)
    await app.evaluate(({ dialog }, chosen) => {
      dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [chosen] })
    }, folder)
    await ui.evaluate(() => window.teneke.chooseDownloadDirectory())
  }
  const ranged = (): string[] => site.rangeRequests?.() ?? []
  const done = (): Promise<boolean> =>
    ui.evaluate(async () =>
      (await window.teneke.getDownloads()).some(
        (d) => d.fileName === 'ranged.bin' && d.status === 'completed'
      )
    )
  try {
    await run()
    expect((await ui.evaluate(() => window.teneke.getSettings())).parallelDownloads).toBe(false)
    await typeAddress(ui, `${site.origin}/ranged.bin`)
    await expect.poll(done, { timeout: 20_000 }).toBe(true)
    expect(ranged()).toEqual(['none'])
    await ui.evaluate(() => window.teneke.clearDownloads())
    rmSync(join(folder, 'ranged.bin'), { force: true })

    expect(await ui.evaluate(() => window.teneke.setSetting('parallelDownloads', true))).toBe(true)
    await run()
    await typeAddress(ui, `${site.origin}/ranged.bin`)
    await expect.poll(done, { timeout: 20_000 }).toBe(true)
    // The first request, then pieces from further into the file.
    const second = ranged().slice(1)
    expect(second[0]).toBe('none')
    expect(second.some((range) => range.startsWith('bytes='))).toBe(true)
    expect(statSync(join(folder, 'ranged.bin')).size).toBe(6 * 1024 * 1024)
  } finally {
    await app.close().catch(() => undefined)
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    } catch (error) {
      console.warn('Could not remove test profile:', error)
    }
  }
})
