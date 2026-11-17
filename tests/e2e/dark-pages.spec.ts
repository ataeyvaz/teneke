// Dark mode for websites: the setting darkens open pages without a reload,
// a page that is dark by itself is left alone, and the right-click menu
// switches a single site (written to the settings as that site's choice).
import { expect, test, type ElectronApplication } from '@playwright/test'
import { launchApp, startTestSite, tabUrl, typeAddress, uiPage } from './helpers'

interface CaughtItem {
  label?: string
  click?: () => void
}
type Caught = { __pageMenu?: CaughtItem[] }

/** The page's root filter ("none" when not dark), read in the page itself. */
const rootFilter = (app: ElectronApplication): Promise<string> =>
  app.evaluate(async ({ webContents }) => {
    const page = webContents.getAllWebContents().find((w) => w.getURL().startsWith('http'))
    if (!page) return 'no page'
    return (await page.executeJavaScript(
      'getComputedStyle(document.documentElement).filter'
    )) as string
  })

test('the setting darkens pages at once; a dark site stays as it is', async () => {
  const site = await startTestSite()
  const app = await launchApp()
  try {
    const ui = await uiPage(app)
    await typeAddress(ui, `${site.origin}/`)
    await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/`)
    await expect.poll(() => rootFilter(app)).toBe('none')

    const setting = await ui.evaluate(() => window.teneke.getSettings())
    await ui.evaluate(
      (darkPages) => window.teneke.setSetting('darkPages', { ...darkPages, enabled: true }),
      setting.darkPages
    )
    await expect.poll(() => rootFilter(app)).toContain('invert')

    // A site with its own dark colours is not turned light.
    await typeAddress(ui, `${site.origin}/dark-site`)
    await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/dark-site`)
    await expect.poll(() => rootFilter(app)).toBe('none')

    // Back to a light page: dark again; switched off: light again.
    await typeAddress(ui, `${site.origin}/second`)
    await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/second`)
    await expect.poll(() => rootFilter(app)).toContain('invert')
    await ui.evaluate(
      (darkPages) => window.teneke.setSetting('darkPages', { ...darkPages, enabled: false }),
      setting.darkPages
    )
    await expect.poll(() => rootFilter(app)).toBe('none')
  } finally {
    await app.close().catch(() => undefined)
    await site.close()
  }
})

test('right-click "dark mode for this site" switches only that site', async () => {
  const site = await startTestSite()
  const app = await launchApp()
  try {
    const ui = await uiPage(app)
    await typeAddress(ui, `${site.origin}/`)
    await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/`)
    await app.evaluate(({ Menu }) => {
      Menu.buildFromTemplate = ((template: CaughtItem[]) => {
        ;(globalThis as unknown as Caught).__pageMenu = template
        return { popup: () => undefined }
      }) as unknown as typeof Menu.buildFromTemplate
    })
    const rightClick = (): Promise<string[]> =>
      app.evaluate(({ webContents }) => {
        ;(globalThis as unknown as Caught).__pageMenu = undefined
        const page = webContents.getAllWebContents().find((w) => w.getURL().startsWith('http'))
        const at = { x: 200, y: 200 }
        page?.sendInputEvent({ type: 'mouseDown', ...at, button: 'right', clickCount: 1 })
        page?.sendInputEvent({ type: 'mouseUp', ...at, button: 'right', clickCount: 1 })
        return ((globalThis as unknown as Caught).__pageMenu ?? []).map((i) => i.label ?? '—')
      })
    const menu = (): Promise<string[]> =>
      app.evaluate(() =>
        ((globalThis as unknown as Caught).__pageMenu ?? []).map((i) => i.label ?? '—')
      )
    const choose = (label: string): Promise<void> =>
      app.evaluate((_electron, wanted) => {
        ;(globalThis as unknown as Caught).__pageMenu?.find((i) => i.label === wanted)?.click?.()
      }, label)

    await rightClick()
    await expect.poll(menu).toContain('Bu sitede karanlık modu aç')
    await choose('Bu sitede karanlık modu aç')
    await expect.poll(() => rootFilter(app)).toContain('invert')
    const host = new URL(site.origin).hostname
    expect((await ui.evaluate(() => window.teneke.getSettings())).darkPages).toEqual({
      enabled: false,
      darkSites: [host],
      lightSites: []
    })

    await rightClick()
    await expect.poll(menu).toContain('Bu sitede karanlık modu kapat')
    await choose('Bu sitede karanlık modu kapat')
    await expect.poll(() => rootFilter(app)).toBe('none')
    expect((await ui.evaluate(() => window.teneke.getSettings())).darkPages.lightSites).toEqual([
      host
    ])
  } finally {
    await app.close().catch(() => undefined)
    await site.close()
  }
})
