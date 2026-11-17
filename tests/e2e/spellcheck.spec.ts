// Spelling check: the setting reaches the websites' session; on a computer
// with a Turkish checker (Windows' own, no download) a right-click on a
// misspelled word offers suggestions that replace it.
import { expect, test, type ElectronApplication } from '@playwright/test'
import { launchApp, pageAt, startTestSite, tabUrl, typeAddress, uiPage } from './helpers'

interface CaughtItem {
  label?: string
  click?: () => void
}
type Caught = { __pageMenu?: CaughtItem[] }

const sessionState = (app: ElectronApplication): Promise<{ on: boolean; languages: string[] }> =>
  app.evaluate(({ webContents }) => {
    const page = webContents.getAllWebContents().find((w) => w.getURL().startsWith('http'))
    if (!page) throw new Error('no page')
    return {
      on: page.session.isSpellCheckerEnabled(),
      languages: page.session.getSpellCheckerLanguages()
    }
  })

test('the spelling setting reaches the session of websites: off and back on', async () => {
  const site = await startTestSite()
  const app = await launchApp()
  try {
    const ui = await uiPage(app)
    await typeAddress(ui, `${site.origin}/spelling`)
    await pageAt(app, `${site.origin}/spelling`)
    await expect.poll(() => sessionState(app)).toEqual({ on: true, languages: ['tr'] })

    await ui.evaluate(() => window.teneke.setSetting('spellcheck', 'off'))
    await expect.poll(async () => (await sessionState(app)).on).toBe(false)
    await ui.evaluate(() => window.teneke.setSetting('spellcheck', 'tr'))
    await expect.poll(() => sessionState(app)).toEqual({ on: true, languages: ['tr'] })
  } finally {
    await app.close().catch(() => undefined)
    await site.close()
  }
})

test('right-click on a misspelled word: suggestions first, one replaces the word', async () => {
  const site = await startTestSite()
  const app = await launchApp()
  const url = `${site.origin}/spelling`
  try {
    const ui = await uiPage(app)
    await typeAddress(ui, url)
    await expect.poll(() => tabUrl(app)).toBe(url)
    await app.evaluate(({ Menu }) => {
      Menu.buildFromTemplate = ((template: CaughtItem[]) => {
        ;(globalThis as unknown as Caught).__pageMenu = template
        return { popup: () => undefined }
      }) as unknown as typeof Menu.buildFromTemplate
    })
    // Focused and typed from main, like a user's typing. A word is checked
    // once the caret has left it (the space).
    await app.evaluate(async ({ webContents }, address) => {
      const page = webContents.getAllWebContents().find((w) => w.getURL() === address)
      if (!page) throw new Error('no page')
      await page.executeJavaScript(`document.getElementById('w').focus(); true`)
      page.focus()
      await page.insertText('evdee ')
    }, url)
    const value = (): Promise<string> =>
      app.evaluate(({ webContents }, address) => {
        const page = webContents.getAllWebContents().find((w) => w.getURL() === address)
        return page?.executeJavaScript(`document.getElementById('w').value`) as Promise<string>
      }, url)
    await expect.poll(value).toBe('evdee ')
    const labels = (): Promise<string[]> =>
      app.evaluate(() =>
        ((globalThis as unknown as Caught).__pageMenu ?? []).map((i) => i.label ?? '—')
      )
    // Right-click on the word itself until the checker has marked it. A
    // right-click on a word not yet marked puts the caret in it (then it is
    // "being typed" and never marked): the caret goes back after the word first.
    await expect
      .poll(async () => {
        await app.evaluate(async ({ webContents }, address) => {
          const page = webContents.getAllWebContents().find((w) => w.getURL() === address)
          if (!page) return
          await page.executeJavaScript(
            `(() => { const w = document.getElementById('w'); w.setSelectionRange(w.value.length, w.value.length); return true })()`
          )
          await new Promise((resolve) => setTimeout(resolve, 700))
          const at = (await page.executeJavaScript(
            `(() => { const r = document.getElementById('w').getBoundingClientRect(); return { x: Math.round(r.left + 30), y: Math.round(r.top + r.height / 2) } })()`
          )) as { x: number; y: number }
          page.sendInputEvent({ type: 'mouseDown', ...at, button: 'right', clickCount: 1 })
          page.sendInputEvent({ type: 'mouseUp', ...at, button: 'right', clickCount: 1 })
        }, url)
        return labels()
      })
      .toContain('Sözlüğe ekle')
    const first = (await labels())[0] ?? ''
    expect(first).not.toBe('Öneri yok')
    await app.evaluate(() => {
      ;(globalThis as unknown as Caught).__pageMenu?.[0]?.click?.()
    })
    await expect.poll(value).toBe(`${first} `)
  } finally {
    await app.close().catch(() => undefined)
    await site.close()
  }
})
