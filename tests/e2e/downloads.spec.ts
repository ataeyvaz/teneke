import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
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
  expect(question).toContain('"setup.exe" bilgisayarınıza zarar verebilir.')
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
