import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { BROWSER_UI_HEIGHT } from '../../src/shared/constants'
import {
  contentPage,
  launchApp,
  startTestSite,
  tabUrl,
  typeAddress,
  uiPage,
  type TestSite
} from './helpers'

let app: ElectronApplication
let site: TestSite
let ui: Page

test.beforeAll(async () => {
  site = await startTestSite()
  app = await launchApp()
  ui = await uiPage(app)
})

test.afterAll(async () => {
  await app.close()
  await site.close()
})

test('starts with the UI served from app:// and a web content view', async () => {
  expect(ui.url()).toBe('app://ui/index.html')
  await expect(ui.getByLabel('Adres çubuğu')).toBeVisible()
  await contentPage(app)
})

test('address bar navigates, shows the site, and back/forward work', async () => {
  const content = await contentPage(app)
  const address = ui.getByLabel('Adres çubuğu')
  const activeTab = ui.getByRole('tab', { selected: true })

  await typeAddress(ui, `${site.origin}/`)
  await expect(content).toHaveURL(`${site.origin}/`)
  // The idle address bar shows the site (never the page-chosen title, which
  // could pretend to be another site); the title goes to the tab.
  await expect(address).toHaveValue(new URL(site.origin).host)
  await expect(activeTab).toContainText('Teneke Test Page')
  // Window title bar: motto · clock (· weather, when online) — page title.
  await expect
    .poll(() => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]?.getTitle() ?? ''))
    .toMatch(
      /^Bana ne abi, en büyük Beşiktaş · \d{2}:\d{2}( · İstanbul -?\d+°C.*)? — Teneke Test Page$/
    )
  // Hover tooltip shows the full address.
  await expect(address).toHaveAttribute('title', `${site.origin}/`)

  await typeAddress(ui, `${site.origin}/second`)
  await expect(content).toHaveURL(`${site.origin}/second`)
  await expect(address).toHaveAttribute('title', `${site.origin}/second`)
  await expect(activeTab).toContainText('Second Page')

  await ui.getByLabel('Geri').click()
  await expect(content).toHaveURL(`${site.origin}/`)
  await expect(ui.getByLabel('İleri')).toBeEnabled()

  await ui.getByLabel('İleri').click()
  await expect(content).toHaveURL(`${site.origin}/second`)
})

test('address bar: click selects all, typing replaces, Esc restores, Ctrl+C copies', async () => {
  const content = await contentPage(app)
  const address = ui.getByLabel('Adres çubuğu')
  const full = `${site.origin}/second`
  await typeAddress(ui, full)
  await expect(content).toHaveURL(full)

  const selection = (): Promise<[number | null, number | null, number]> =>
    address.evaluate((input: HTMLInputElement) => [
      input.selectionStart,
      input.selectionEnd,
      input.value.length
    ])

  // First click: the full URL replaces the site label and is all selected.
  await address.click()
  await expect(address).toHaveValue(full)
  expect(await selection()).toEqual([0, full.length, full.length])

  // Ctrl+C copies the full address (the clipboard is restored afterwards).
  const saved = await app.evaluate(({ clipboard }) => clipboard.readText())
  try {
    await address.press('Control+c')
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(full)
  } finally {
    await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), saved)
  }

  // Typing replaces the selected address.
  await address.pressSequentially('abc')
  await expect(address).toHaveValue('abc')

  // Esc brings the original address back, selected; a second Esc leaves.
  await address.press('Escape')
  await expect(address).toHaveValue(full)
  await expect.poll(selection).toEqual([0, full.length, full.length])
  await address.press('Escape')
  await expect(address).not.toBeFocused()
  await expect(address).toHaveValue(new URL(site.origin).host)

  // A second click on the focused bar places the caret (no select-all).
  await address.click()
  await expect.poll(selection).toEqual([0, full.length, full.length])
  await address.click({ position: { x: 10, y: 8 } })
  const [start, end] = await selection()
  expect(start).toBe(end)
  await address.press('Escape')
})

test.describe('security', () => {
  let content: Page

  test.beforeEach(async () => {
    content = await contentPage(app)
    await typeAddress(ui, `${site.origin}/`)
    await expect(content).toHaveURL(`${site.origin}/`)
  })

  test('websites cannot reach Node.js or the browser UI API', async () => {
    const globals = await content.evaluate(() => {
      const g = globalThis as Record<string, unknown>
      return {
        require: typeof g['require'],
        process: typeof g['process'],
        teneke: typeof g['teneke']
      }
    })
    expect(globals).toEqual({ require: 'undefined', process: 'undefined', teneke: 'undefined' })
  })

  test('websites cannot navigate to file:// or other local schemes', async () => {
    for (const target of ['file:///C:/Windows/win.ini', 'app://ui/index.html']) {
      await content.evaluate((url) => {
        window.location.href = url
      }, target)
      await content.waitForTimeout(500)
      expect(await tabUrl(app)).toBe(`${site.origin}/`)
    }
  })

  test('pop-ups to local files or without a user click are blocked', async () => {
    const pagesBefore = app.windows().length
    await content.evaluate(() => {
      window.open('file:///C:/Windows/win.ini')
    })
    await content.waitForTimeout(500)
    expect(app.windows()).toHaveLength(pagesBefore)

    // A script opening a pop-up on its own (no click) is blocked too.
    await content.evaluate((url) => {
      window.open(url)
    }, `${site.origin}/second`)
    await content.waitForTimeout(500)
    expect(app.windows()).toHaveLength(pagesBefore)
    expect(await tabUrl(app)).toBe(`${site.origin}/`)
  })

  // Permissions the user is asked about: see permissions.spec.ts.
  test('permissions nobody is asked about are denied', async () => {
    const result = await content.evaluate(async () => {
      const midi = await navigator
        .requestMIDIAccess({ sysex: true })
        .then(() => 'granted')
        .catch((error: unknown) => `denied:${error instanceof Error ? error.name : ''}`)
      const geolocation = await new Promise<string>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          () => {
            resolve('granted')
          },
          (error) => {
            resolve(`denied:${String(error.code)}`)
          }
        )
      })
      return { geolocation, midi }
    })
    expect(result).toEqual({ geolocation: 'denied:1', midi: 'denied:NotAllowedError' })
  })

  test('owner-approved low-risk permissions work after a click', async () => {
    // Note: this writes "teneke-e2e" to the system clipboard.
    await typeAddress(ui, `${site.origin}/permissions`)
    await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/permissions`)
    const result = (key: string): Promise<unknown> =>
      content.evaluate((k) => (window as unknown as Record<string, unknown>)[k], key)

    await content.click('#copy')
    await expect.poll(() => result('copy')).toBe('ok')

    await content.click('#lock')
    await expect.poll(() => result('lock')).toBe('ok')
    await content.evaluate(() => {
      document.exitPointerLock()
    })
  })

  test('HTML fullscreen hides the toolbar and fills the window; leaving restores it', async () => {
    await typeAddress(ui, `${site.origin}/permissions`)
    await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/permissions`)
    const windowState = (): Promise<{ fullscreen: boolean; contentTop: number }> =>
      app.evaluate(({ BaseWindow, webContents }) => {
        const win = BaseWindow.getAllWindows()[0]
        const tab = webContents.getAllWebContents().find((w) => !w.getURL().startsWith('app://'))
        const view = win?.contentView.children.find(
          (child) => 'webContents' in child && child.webContents === tab
        )
        return { fullscreen: win?.isFullScreen() ?? false, contentTop: view?.getBounds().y ?? -1 }
      })

    await content.click('#fullscreen')
    await expect.poll(windowState).toEqual({ fullscreen: true, contentTop: 0 })

    await content.evaluate(() => document.exitFullscreen())
    await expect.poll(windowState).toEqual({ fullscreen: false, contentTop: BROWSER_UI_HEIGHT })
    await expect(ui.getByLabel('Adres çubuğu')).toBeVisible()
  })
})
