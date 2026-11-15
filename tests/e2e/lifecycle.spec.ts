import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { contentPage, launchApp, startTestSite, tabUrl, typeAddress, uiPage } from './helpers'

// Regression: closing the window used to throw "Object has been destroyed",
// which shows a blocking error dialog and keeps the process alive.
test('closing the window quits the app without errors', async () => {
  const app = await launchApp()
  const errors: string[] = []
  app.process().stderr?.on('data', (chunk: Buffer) => {
    const text = chunk.toString()
    if (/Uncaught|A JavaScript error occurred|Object has been destroyed/i.test(text)) {
      errors.push(text)
    }
  })
  await uiPage(app)

  const exited = app.waitForEvent('close', { timeout: 10_000 })
  // The app may quit before this call returns its answer (that is the point):
  // a "target closed" here is expected. What counts is checked below.
  await app
    .evaluate(({ BaseWindow }) => {
      BaseWindow.getAllWindows()[0]?.close()
    })
    .catch(() => undefined)
  await exited

  expect(errors).toEqual([])
})

// The settings database lives in the profile folder (and is not silently
// replaced by the temporary in-memory fallback).
test('creates the user database in the profile folder', async () => {
  const app = await launchApp()
  try {
    await uiPage(app)
    const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'))
    await expect.poll(() => existsSync(join(userData, 'teneke.db'))).toBe(true)
  } finally {
    await app.close()
  }
})

// A site with "unsaved changes" (beforeunload) must not silently block closing:
// the user is asked, like in Chrome. The native dialog is stubbed in the main process.
for (const [answer, label, expectExit] of [
  [0, 'Ayrıl (leave)', true],
  [1, 'Kal (stay)', false]
] as const) {
  test(`beforeunload asks the user; answering "${label}" ${expectExit ? 'closes' : 'keeps'} the window`, async () => {
    const site = await startTestSite()
    const app = await launchApp()
    let dialogShown = false
    app.process().stdout?.on('data', (chunk: Buffer) => {
      if (chunk.toString().includes('E2E_DIALOG_ASKED')) dialogShown = true
    })
    try {
      const ui = await uiPage(app)
      const content = await contentPage(app)
      await typeAddress(ui, `${site.origin}/unsaved`)
      await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/unsaved`)
      // beforeunload only fires after the user interacted with the page.
      await content.click('#field')
      await content.keyboard.type('x')

      await app.evaluate(({ dialog }, choice) => {
        const store = globalThis as unknown as { __asked: number }
        store.__asked = 0
        dialog.showMessageBoxSync = () => {
          store.__asked++
          console.log('E2E_DIALOG_ASKED')
          return choice
        }
      }, answer)

      const exited = app.waitForEvent('close', { timeout: 10_000 }).then(
        () => true,
        () => false
      )
      await app.evaluate(({ BaseWindow }) => {
        BaseWindow.getAllWindows()[0]?.close()
      })

      if (expectExit) {
        expect(await exited).toBe(true)
        expect(dialogShown).toBe(true)
      } else {
        await new Promise((resolve) => setTimeout(resolve, 1500))
        const state = await app.evaluate(({ BaseWindow }) => ({
          windows: BaseWindow.getAllWindows().length,
          asked: (globalThis as unknown as { __asked: number }).__asked
        }))
        expect(state).toEqual({ windows: 1, asked: 1 })
      }
    } finally {
      // Cleanup: answer "leave" from now on, otherwise "stay" would (correctly)
      // keep the app open and block closing it.
      await app
        .evaluate(({ dialog }) => {
          dialog.showMessageBoxSync = () => 0
        })
        .catch(() => undefined)
      await app.close().catch(() => undefined)
      await site.close()
    }
  })
}

// Regression (2026-11-15): the window shows a moment before its first tab
// opens; an address typed in that moment used to be lost (the tab stayed on
// the start page). Measured by typing as early as the address bar exists.
test('an address typed right at startup is not lost', async () => {
  const site = await startTestSite()
  const app = await launchApp()
  try {
    const ui = await uiPage(app)
    await ui.getByLabel('Adres çubuğu').waitFor()
    await ui.evaluate((url) => window.teneke.navigate(url), `${site.origin}/second`)
    await expect.poll(() => tabUrl(app), { timeout: 10_000 }).toBe(`${site.origin}/second`)
    // ...and no second, empty tab was opened after it.
    await new Promise((resolve) => setTimeout(resolve, 1500))
    const tabs = await app.evaluate(
      ({ BaseWindow, WebContentsView }) =>
        (BaseWindow.getAllWindows()[0]?.contentView.children ?? []).filter(
          (view) =>
            view instanceof WebContentsView && !view.webContents.getURL().startsWith('app://')
        ).length
    )
    expect(tabs).toBe(1)
  } finally {
    await app.close()
    await site.close()
  }
})
