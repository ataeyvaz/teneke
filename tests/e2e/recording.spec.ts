import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import {
  launchApp,
  pageAt,
  startTestSite,
  tabUrl,
  typeAddress,
  uiPage,
  type TestSite
} from './helpers'

let app: ElectronApplication
let site: TestSite
let ui: Page
let videos: string

test.beforeEach(async () => {
  site = await startTestSite()
  app = await launchApp()
  ui = await uiPage(app)
  // Recordings go to <Videos>\Teneke: a throw-away folder, never the owner's.
  videos = mkdtempSync(join(tmpdir(), 'teneke-videos-'))
  await app.evaluate(({ app: electronApp }, dir) => {
    electronApp.setPath('videos', dir)
  }, videos)
})

test.afterEach(async () => {
  await app.close()
  await site.close()
  rmSync(videos, { recursive: true, force: true })
})

const savedDir = (): string => join(videos, 'Teneke')

function savedVideos(): string[] {
  try {
    return readdirSync(savedDir()).filter((name) => name.endsWith('.webm'))
  } catch {
    return []
  }
}

/** Index of a byte pattern in a buffer after `from`, or -1. */
function find(bytes: Buffer, pattern: number[], from = 0): number {
  return bytes.indexOf(Buffer.from(pattern), from)
}

/** Duration (ms, at Matroska's default 1 ms ticks) and frame size of a WebM. */
function webmInfo(bytes: Buffer): { durationMs: number; width: number; height: number } {
  const duration = find(bytes, [0x44, 0x89, 0x88])
  expect(duration).toBeGreaterThan(0)
  const tracks = find(bytes, [0x16, 0x54, 0xae, 0x6b])
  expect(tracks).toBeGreaterThan(0)
  // PixelWidth (0xB0) / PixelHeight (0xBA) with a 2-byte size.
  const width = find(bytes, [0xb0, 0x82], tracks)
  const height = find(bytes, [0xba, 0x82], tracks)
  return {
    durationMs: bytes.readDoubleBE(duration + 3),
    width: bytes.readUInt16BE(width + 2),
    height: bytes.readUInt16BE(height + 2)
  }
}

async function openPage(path: string, title: string): Promise<void> {
  await typeAddress(ui, `${site.origin}${path}`)
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}${path}`)
  await expect(ui.getByRole('tab', { selected: true })).toContainText(title)
}

async function startRecording(): Promise<void> {
  await ui.getByRole('button', { name: 'Ekran görüntüsü' }).click()
  await expect(ui.getByTestId('capture-overlay')).toBeVisible()
  await ui.getByRole('button', { name: 'Video kaydet' }).click()
  await expect(ui.getByTestId('capture-overlay')).toBeHidden()
  await expect(ui.getByRole('status', { name: 'Video kaydediliyor' })).toBeVisible()
}

test('records the page area to Videos\\Teneke as a WebM with a duration', async () => {
  await openPage('/second', 'Second Page')
  await startRecording()
  await expect(ui.getByTestId('recording-time')).toHaveText('0:02', { timeout: 10_000 })

  await ui.getByRole('button', { name: 'Durdur' }).click()
  await expect(ui.getByRole('status', { name: 'Video kaydediliyor' })).toBeHidden()
  await expect(ui.getByRole('status', { name: 'Ekran görüntüsü sonucu' })).toContainText(
    'Kaydedildi: Videolar\\Teneke\\Teneke '
  )

  const files = savedVideos()
  expect(files).toHaveLength(1)
  const bytes = readFileSync(join(savedDir(), files[0] ?? ''))
  // EBML magic: a Matroska / WebM file.
  expect([...bytes.subarray(0, 4)]).toEqual([0x1a, 0x45, 0xdf, 0xa3])
  const info = webmInfo(bytes)
  expect(info.durationMs).toBeGreaterThan(1500)
  expect(info.durationMs).toBeLessThan(15_000)

  // Only the page area: as wide as the window, lower than it (bars left out).
  const view = await ui.evaluate(() => ({
    width: Math.round(window.innerWidth * window.devicePixelRatio),
    height: Math.round(window.innerHeight * window.devicePixelRatio)
  }))
  expect(Math.abs(info.width - view.width)).toBeLessThanOrEqual(2)
  expect(info.height).toBeLessThan(view.height - 40)
  expect(info.height).toBeGreaterThan(view.height / 2)
})

test('a short recording is saved and offers "Klasörde göster"', async () => {
  await openPage('/second', 'Second Page')
  await startRecording()
  await expect(ui.getByTestId('recording-time')).toHaveText('0:01', { timeout: 10_000 })
  await ui.getByRole('button', { name: 'Durdur' }).click()
  await expect(ui.getByRole('status', { name: 'Ekran görüntüsü sonucu' })).toContainText(
    'Kaydedildi: Videolar\\Teneke\\'
  )
  await expect(ui.getByRole('button', { name: 'Klasörde göster' })).toBeVisible()
  expect(savedVideos()).toHaveLength(1)
})

test('neither the UI nor a website can capture the screen on its own', async () => {
  await openPage('/second', 'Second Page')
  // The UI without "Video kaydet": main has not opened the gate.
  const fromUi = await ui.evaluate(() =>
    navigator.mediaDevices.getDisplayMedia({ video: true }).then(
      (stream) => {
        for (const track of stream.getTracks()) track.stop()
        return 'granted'
      },
      (error: unknown) => (error instanceof Error ? error.name : String(error))
    )
  )
  expect(fromUi).toBe('NotAllowedError')

  // A website, even while the UI is recording.
  await startRecording()
  const page = await pageAt(app, `${site.origin}/second`)
  const fromSite = await page.evaluate(() =>
    navigator.mediaDevices.getDisplayMedia({ video: true }).then(
      (stream) => {
        for (const track of stream.getTracks()) track.stop()
        return 'granted'
      },
      (error: unknown) => (error instanceof Error ? error.name : String(error))
    )
  )
  expect(fromSite).toBe('NotAllowedError')
  await ui.getByRole('button', { name: 'Durdur' }).click()
  await expect(ui.getByRole('status', { name: 'Video kaydediliyor' })).toBeHidden()
})

test('the chosen length is shown and remembered', async () => {
  await openPage('/second', 'Second Page')
  await ui.getByRole('button', { name: 'Ekran görüntüsü' }).click()
  await expect(ui.getByRole('combobox', { name: 'Kayıt süresi' })).toHaveValue('10')
  await ui.getByRole('combobox', { name: 'Kayıt süresi' }).selectOption('5')
  await ui.getByRole('button', { name: 'Video kaydet' }).click()
  await expect(ui.getByRole('status', { name: 'Video kaydediliyor' })).toContainText('/ 5:00')
  await ui.getByRole('button', { name: 'Durdur' }).click()
  await expect(ui.getByRole('status', { name: 'Video kaydediliyor' })).toBeHidden()
  await ui.getByRole('button', { name: 'Ekran görüntüsü' }).click()
  await expect(ui.getByRole('combobox', { name: 'Kayıt süresi' })).toHaveValue('5')
})

test('the recording stops by itself when its time is up', async () => {
  // A 2.5 second limit instead of minutes (development builds only).
  await app.close()
  app = await launchApp({ env: { TENEKE_E2E_RECORDING_LIMIT_MS: '2500' } })
  ui = await uiPage(app)
  await app.evaluate(({ app: electronApp }, dir) => {
    electronApp.setPath('videos', dir)
  }, videos)

  await openPage('/second', 'Second Page')
  await startRecording()
  // Nobody presses "Durdur".
  await expect(ui.getByRole('status', { name: 'Video kaydediliyor' })).toBeHidden({
    timeout: 10_000
  })
  await expect(ui.getByRole('status', { name: 'Ekran görüntüsü sonucu' })).toContainText(
    'süre doldu'
  )
  const files = savedVideos()
  expect(files).toHaveLength(1)
  const info = webmInfo(readFileSync(join(savedDir(), files[0] ?? '')))
  expect(info.durationMs).toBeGreaterThan(1500)
  expect(info.durationMs).toBeLessThanOrEqual(2500)
})
