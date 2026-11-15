// "PDF'e ekle": screenshots collected in a basket and written as one PDF into
// <Documents>\Teneke (a throw-away folder here, never the owner's).
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { A4_HEIGHT_PT, A4_WIDTH_PT, PT_PER_PX } from '../../src/main/capture/pdf-layout'
import { launchApp, startTestSite, tabUrl, typeAddress, uiPage, type TestSite } from './helpers'

let app: ElectronApplication
let site: TestSite
let ui: Page
let documents: string
let basketButton: Locator
let panel: Locator

test.beforeEach(async () => {
  site = await startTestSite()
  app = await launchApp()
  ui = await uiPage(app)
  documents = mkdtempSync(join(tmpdir(), 'teneke-documents-'))
  await app.evaluate(({ app: electronApp }, dir) => {
    electronApp.setPath('documents', dir)
  }, documents)
  basketButton = ui.getByRole('button', { name: 'PDF sepeti', exact: true })
  panel = ui.getByRole('dialog', { name: 'PDF sepeti' })
  await typeAddress(ui, `${site.origin}/tall`)
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/tall`)
  await expect(ui.getByRole('tab', { selected: true })).toContainText('Tall Page')
})

test.afterEach(async () => {
  await app.close()
  await site.close()
  rmSync(documents, { recursive: true, force: true })
})

function savedPdfs(): string[] {
  try {
    return readdirSync(join(documents, 'Teneke')).filter((name) => name.endsWith('.pdf'))
  } catch {
    return []
  }
}

/** Page sizes (points) of a saved PDF, read from its page objects. */
function pageSizes(name: string): { width: number; height: number }[] {
  const text = readFileSync(join(documents, 'Teneke', name)).toString('latin1')
  expect(text.startsWith('%PDF-1.4')).toBe(true)
  expect(text.endsWith('%%EOF\n')).toBe(true)
  const sizes = [...text.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((match) => ({
    width: Number(match[1]),
    height: Number(match[2])
  }))
  expect(text).toContain(`/Count ${String(sizes.length)} `)
  return sizes
}

/** Adds a picture to the basket from the screenshot screen. */
async function addToBasket(button: 'PDF’e ekle' | 'Tüm sayfayı PDF’e ekle'): Promise<void> {
  await ui.getByRole('button', { name: 'Ekran görüntüsü' }).click()
  await expect(ui.getByTestId('capture-overlay')).toBeVisible()
  await ui.getByRole('button', { name: button, exact: true }).click()
  await expect(ui.getByTestId('capture-overlay')).toBeHidden()
  await expect(ui.getByRole('status', { name: 'Ekran görüntüsü sonucu' })).toContainText(
    'PDF sepetine eklendi'
  )
}

test('pictures are collected, reordered and saved as A4 pages', async () => {
  // Nothing collected yet: no basket button in the toolbar.
  await expect(basketButton).toBeHidden()

  await addToBasket('Tüm sayfayı PDF’e ekle')
  await expect(basketButton).toContainText('1')
  await addToBasket('PDF’e ekle')
  await expect(basketButton).toContainText('2')
  // Nothing is written until the user asks for the PDF.
  expect(savedPdfs()).toEqual([])

  await basketButton.click()
  const rows = panel.getByRole('list', { name: 'Sepetteki görüntüler' }).getByRole('listitem')
  await expect(rows).toHaveCount(2)
  const sizeOf = async (index: number): Promise<string> =>
    /\d+ × \d+/.exec(await rows.nth(index).innerText())?.[0] ?? ''
  const tall = await sizeOf(0)
  const visible = await sizeOf(1)
  expect(tall).not.toBe(visible)

  // The visible-area picture goes first.
  await panel.getByRole('button', { name: '2. görüntüyü yukarı taşı' }).click()
  await expect.poll(() => sizeOf(0)).toBe(visible)

  await expect(panel.getByRole('radio', { name: /A4 sayfalar/ })).toBeChecked()
  await panel.getByRole('button', { name: 'PDF olarak kaydet' }).click()
  await expect(panel).toBeHidden()
  const note = ui.getByRole('status', { name: 'Ekran görüntüsü sonucu' })
  await expect(note).toContainText(/Kaydedildi: Belgeler\\Teneke\\Teneke .*\.pdf \(\d+ sayfa\)/)

  const [file, ...others] = savedPdfs()
  expect(others).toEqual([])
  const pages = pageSizes(file ?? '')
  // One page for the visible area, several for the 3000 px page.
  expect(pages.length).toBeGreaterThanOrEqual(3)
  for (const page of pages) {
    expect(page.width).toBeCloseTo(A4_WIDTH_PT, 1)
    expect(page.height).toBeCloseTo(A4_HEIGHT_PT, 1)
  }
  // The basket is empty again and its button gone.
  await expect(basketButton).toBeHidden()
  expect(await ui.evaluate(() => window.teneke.pdfList())).toEqual([])
})

test('"Kesintisiz": one page per picture, as large as the picture; the choice is remembered', async () => {
  await addToBasket('PDF’e ekle')
  await basketButton.click()
  const [item] = await ui.evaluate(() => window.teneke.pdfList())
  if (!item) throw new Error('basket is empty')

  await panel.getByRole('radio', { name: /Kesintisiz/ }).check()
  await expect
    .poll(async () => (await ui.evaluate(() => window.teneke.getSettings())).pdfLayout)
    .toBe('continuous')
  await panel.getByRole('button', { name: 'PDF olarak kaydet' }).click()
  await expect(panel).toBeHidden()
  await expect.poll(savedPdfs).toHaveLength(1)

  const pages = pageSizes(savedPdfs()[0] ?? '')
  expect(pages).toHaveLength(1)
  expect(pages[0]?.width).toBeCloseTo(item.width * PT_PER_PX, 1)
  expect(pages[0]?.height).toBeCloseTo(item.height * PT_PER_PX, 1)

  // Next time the panel offers the same layout.
  await addToBasket('PDF’e ekle')
  await basketButton.click()
  await expect(panel.getByRole('radio', { name: /Kesintisiz/ })).toBeChecked()
})

test('pictures can be taken out; the UI can name pictures only by id and never a file', async () => {
  await addToBasket('PDF’e ekle')
  await addToBasket('PDF’e ekle')
  await basketButton.click()
  await panel.getByRole('button', { name: '1. görüntüyü sepetten çıkar' }).click()
  await expect(
    panel.getByRole('list', { name: 'Sepetteki görüntüler' }).getByRole('listitem')
  ).toHaveCount(1)

  // Unknown ids change nothing; malformed requests are rejected.
  expect(await ui.evaluate(() => window.teneke.pdfRemove(9999))).toBe(false)
  expect(await ui.evaluate(() => window.teneke.pdfMove(9999, 0))).toBe(false)
  await expect(ui.evaluate(() => window.teneke.pdfSave('C:\\x.pdf' as never))).rejects.toThrow()
  await expect(ui.evaluate(() => window.teneke.pdfMove(1, -1))).rejects.toThrow()
  expect(savedPdfs()).toEqual([])

  await panel.getByRole('button', { name: 'Sepeti boşalt' }).click()
  await expect(panel).toContainText('Sepet boş')
  // An empty basket has nothing to save.
  expect(await ui.evaluate(() => window.teneke.pdfSave('a4'))).toEqual({
    ok: false,
    fileName: null,
    pages: 0
  })
  expect(savedPdfs()).toEqual([])
})
