// Window state: the main window comes back at the size and position it had
// when it closed, and maximized if it was (owner report 2026-11-16).
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type ElectronApplication } from '@playwright/test'
import { launchApp, uiPage } from './helpers'

let profile: string

test.beforeEach(() => {
  profile = mkdtempSync(join(tmpdir(), 'teneke-window-'))
})

test.afterEach(() => {
  // Windows may hold the profile's files a moment after the app exited.
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  } catch (error) {
    console.warn(`Could not remove test profile ${profile}:`, error)
  }
})

interface WindowInfo {
  normal: { x: number; y: number; width: number; height: number }
  maximized: boolean
  visible: boolean
}

async function start(): Promise<ElectronApplication> {
  const app = await launchApp({ profile })
  await uiPage(app)
  return app
}

const info = (app: ElectronApplication): Promise<WindowInfo | null> =>
  app.evaluate(({ BaseWindow }) => {
    const win = BaseWindow.getAllWindows()[0]
    if (!win) return null
    return { normal: win.getNormalBounds(), maximized: win.isMaximized(), visible: win.isVisible() }
  })

const wanted = { x: 120, y: 90, width: 900, height: 640 }

test('size, position and maximized state come back after a restart', async () => {
  const first = await start()
  await expect.poll(async () => (await info(first))?.visible).toBe(true)
  await first.evaluate(({ BaseWindow }, bounds) => {
    BaseWindow.getAllWindows()[0]?.setBounds(bounds)
  }, wanted)
  await expect.poll(async () => (await info(first))?.normal).toEqual(wanted)
  await first.close()

  const second = await start()
  try {
    await expect.poll(async () => (await info(second))?.visible).toBe(true)
    const restored = await info(second)
    expect(restored?.normal).toEqual(wanted)
    expect(restored?.maximized).toBe(false)
    await second.evaluate(({ BaseWindow }) => {
      BaseWindow.getAllWindows()[0]?.maximize()
    })
    await expect.poll(async () => (await info(second))?.maximized).toBe(true)
  } finally {
    await second.close()
  }

  const third = await start()
  try {
    await expect.poll(async () => (await info(third))?.visible).toBe(true)
    const restored = await info(third)
    expect(restored?.maximized).toBe(true)
    // Un-maximizing goes back to the size it had before.
    expect(restored?.normal).toEqual(wanted)
  } finally {
    await third.close()
  }
})
