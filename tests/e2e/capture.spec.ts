import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import {
  launchApp,
  startTestSite,
  tabUrl,
  typeAddress,
  uiPage,
  visibleSiteViews,
  type TestSite
} from './helpers'

let app: ElectronApplication
let site: TestSite
let ui: Page
let pictures: string

test.beforeEach(async () => {
  site = await startTestSite()
  app = await launchApp()
  ui = await uiPage(app)
  // Screenshots go to <Pictures>\Teneke: a throw-away folder, never the owner's.
  pictures = mkdtempSync(join(tmpdir(), 'teneke-pictures-'))
  await app.evaluate(({ app: electronApp }, dir) => {
    electronApp.setPath('pictures', dir)
  }, pictures)
})

test.afterEach(async () => {
  await app.close()
  await site.close()
  rmSync(pictures, { recursive: true, force: true })
})

const overlay = (): ReturnType<Page['getByTestId']> => ui.getByTestId('capture-overlay')
const savedDir = (): string => join(pictures, 'Teneke')

function savedFiles(): string[] {
  try {
    return readdirSync(savedDir()).filter((name) => name.endsWith('.png'))
  } catch {
    return []
  }
}

/** Width and height of a PNG file (from its IHDR header). */
function pngSize(name: string): { width: number; height: number } {
  const bytes = readFileSync(join(savedDir(), name))
  expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG')
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

async function openPage(path: string, title: string): Promise<void> {
  await typeAddress(ui, `${site.origin}${path}`)
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}${path}`)
  await expect(ui.getByRole('tab', { selected: true })).toContainText(title)
}

/** The page area in DIP (where the overlay is drawn). */
async function overlayBox(): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await overlay().boundingBox()
  if (!box) throw new Error('overlay not visible')
  return box
}

test('select an area and save it; the pages come back afterwards', async () => {
  await openPage('/second', 'Second Page')
  await ui.getByRole('button', { name: 'Ekran görüntüsü' }).click()
  await expect(overlay()).toBeVisible()
  // The website is hidden behind the frozen picture (it cannot sit above it).
  await expect.poll(() => visibleSiteViews(app)).toBe(0)

  const box = await overlayBox()
  await ui.mouse.move(box.x + 100, box.y + 120)
  await ui.mouse.down()
  await ui.mouse.move(box.x + 300, box.y + 220, { steps: 5 })
  await ui.mouse.up()
  await expect(ui.getByTestId('capture-selection')).toContainText('200 × 100')

  await ui.getByRole('button', { name: 'Kaydet', exact: true }).click()
  await expect(overlay()).toBeHidden()
  await expect(ui.getByRole('status', { name: 'Ekran görüntüsü sonucu' })).toContainText(
    'Kaydedildi: Resimler\\Teneke\\Teneke '
  )
  await expect.poll(() => visibleSiteViews(app)).toBe(1)

  const files = savedFiles()
  expect(files).toHaveLength(1)
  const name = files[0] ?? ''
  expect(name).toMatch(/^Teneke \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.png$/)
  // Display scaling (100 %, 125 %...) makes the file bigger than the DIP selection.
  const scale = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().scaleFactor)
  const size = pngSize(name)
  expect(Math.abs(size.width - 200 * scale)).toBeLessThanOrEqual(2)
  expect(Math.abs(size.height - 100 * scale)).toBeLessThanOrEqual(2)

  // A second screenshot never overwrites the first.
  await ui.getByRole('button', { name: 'Ekran görüntüsü' }).click()
  await expect(overlay()).toBeVisible()
  await overlay().press('Enter') // whole visible area
  await expect.poll(() => savedFiles().length).toBe(2)
})

test('Esc leaves without saving; copy puts a picture on the clipboard', async () => {
  await openPage('/second', 'Second Page')
  await ui.getByRole('button', { name: 'Ekran görüntüsü' }).click()
  await expect(overlay()).toBeVisible()
  await overlay().press('Escape')
  await expect(overlay()).toBeHidden()
  await expect.poll(() => visibleSiteViews(app)).toBe(1)
  expect(savedFiles()).toHaveLength(0)

  await app.evaluate(async ({ clipboard }) => {
    await clipboard.writeText('before')
  })
  await ui.getByRole('button', { name: 'Ekran görüntüsü' }).click()
  await ui.getByRole('button', { name: 'Kopyala' }).click()
  await expect(ui.getByRole('status', { name: 'Ekran görüntüsü sonucu' })).toContainText(
    'Panoya kopyalandı'
  )
  expect(await app.evaluate(({ clipboard }) => clipboard.has('image/png'))).toBe(true)
  expect(savedFiles()).toHaveLength(0)
})

test('full page takes what is below the fold too', async () => {
  await openPage('/tall', 'Tall Page')
  await ui.getByRole('button', { name: 'Ekran görüntüsü' }).click()
  const box = await overlayBox()
  await ui.getByRole('button', { name: 'Tüm sayfayı kaydet' }).click()
  await expect(ui.getByRole('status', { name: 'Ekran görüntüsü sonucu' })).toContainText(
    'Kaydedildi'
  )
  await expect.poll(() => savedFiles().length).toBe(1)
  const scale = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().scaleFactor)
  const size = pngSize(savedFiles()[0] ?? '')
  expect(size.height).toBeGreaterThan(box.height * scale * 2)
  expect(size.height).toBeGreaterThanOrEqual(Math.floor(3000 * scale))
  // Visible width only (no sideways growth).
  expect(size.width).toBeLessThanOrEqual(Math.ceil(box.width * scale) + 2)
  await expect.poll(() => visibleSiteViews(app)).toBe(1)
})

test('split view: both panes in one picture', async () => {
  await openPage('/second', 'Second Page')
  await ui.getByRole('button', { name: 'Yan yana' }).click()
  await expect.poll(() => visibleSiteViews(app)).toBe(2)
  // The new right pane opened the home page: show a local page there too.
  await openPage('/tall', 'Tall Page')
  await ui.getByRole('button', { name: 'Ekran görüntüsü' }).click()
  await expect(overlay()).toBeVisible()
  await expect.poll(() => visibleSiteViews(app)).toBe(0)
  const box = await overlayBox()
  await ui.getByRole('button', { name: 'Kaydet', exact: true }).click()
  await expect.poll(() => savedFiles().length).toBe(1)
  const scale = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().scaleFactor)
  const size = pngSize(savedFiles()[0] ?? '')
  expect(Math.abs(size.width - box.width * scale)).toBeLessThanOrEqual(2)
  await expect.poll(() => visibleSiteViews(app)).toBe(2)
})

test('a website cannot start or finish a screenshot', async () => {
  await openPage('/second', 'Second Page')
  const page = app.windows().find((p) => p.url().startsWith(site.origin))
  if (!page) throw new Error('no content page')
  // Websites get no preload: the browser's API does not exist for them.
  expect(await page.evaluate(() => typeof (window as { teneke?: unknown }).teneke)).toBe(
    'undefined'
  )
})
