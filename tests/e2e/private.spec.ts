// Private window (Ctrl+Shift+N): its own in-memory session with every rule
// of the normal one (permissions, blocker, identity), nothing shared with the
// normal window, nothing recorded, everything gone when it closes.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import {
  keyPress,
  launchApp,
  pageAt,
  sendInput,
  startTestSite,
  tabUrl,
  typeAddress,
  uiPage,
  type TestSite
} from './helpers'

declare global {
  interface Window {
    trackerRan?: boolean
  }
}

let app: ElectronApplication
let site: TestSite
let ui: Page
let dir: string

test.beforeEach(async () => {
  site = await startTestSite()
  // Offline filter list (see ad-blocker.spec.ts).
  dir = mkdtempSync(join(tmpdir(), 'teneke-private-'))
  const list = join(dir, 'filters.txt')
  writeFileSync(list, '||ads.test-site.com^\n##.ad-banner\n')
  app = await launchApp({
    env: { TENEKE_E2E_FILTERS: list },
    args: ['--host-resolver-rules=MAP ads.test-site.com 127.0.0.1']
  })
  ui = await uiPage(app)
  await typeAddress(ui, `${site.origin}/`)
  await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/`)
})

test.afterEach(async () => {
  await app.close().catch(() => undefined)
  await site.close()
  rmSync(dir, { recursive: true, force: true })
})

/** Opens a private window with Ctrl+Shift+N and returns its browser UI. */
async function openPrivate(): Promise<Page> {
  const before = app.windows().filter((page) => page.url().includes('private=1')).length
  await sendInput(app, `${site.origin}/`, keyPress('N', ['control', 'shift']))
  for (let attempt = 0; attempt < 100; attempt++) {
    const pages = app.windows().filter((page) => page.url().includes('private=1'))
    const page = pages[before]
    if (page) {
      await page.getByLabel('Adres çubuğu').waitFor()
      return page
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('no private window')
}

/** Whether the pages at `url` keep their data on disk (the normal session does). */
const persistent = (url: string): Promise<boolean[]> =>
  app.evaluate(
    ({ webContents }, url) =>
      webContents
        .getAllWebContents()
        .filter((contents) => contents.getURL() === url)
        .map((contents) => contents.session.isPersistent()),
    url
  )

test('Ctrl+Shift+N opens a private window: its own session, marked as private', async () => {
  const privateUi = await openPrivate()
  await expect(privateUi.getByRole('note', { name: 'Gizli pencere' })).toBeVisible()
  await expect(privateUi.getByText('Gizli penceredesin.')).toBeVisible()
  // The normal window is not marked.
  await expect(ui.getByRole('note', { name: 'Gizli pencere' })).toBeHidden()

  await typeAddress(privateUi, `${site.origin}/second`)
  await expect.poll(() => persistent(`${site.origin}/second`)).toEqual([false])
  expect(await persistent(`${site.origin}/`)).toEqual([true])
  expect(
    await app.evaluate(({ BaseWindow }) =>
      BaseWindow.getAllWindows().some((win) => win.getTitle().startsWith('Gizli pencere'))
    )
  ).toBe(true)
})

test('nothing is shared with the normal window, nothing is recorded, nothing outlives it', async () => {
  const normal = await pageAt(app, `${site.origin}/`)
  await normal.evaluate(() => {
    document.cookie = 'who=normal; max-age=3600'
    localStorage.setItem('who', 'normal')
  })

  let privateUi = await openPrivate()
  await typeAddress(privateUi, `${site.origin}/second`)
  let page = await pageAt(app, `${site.origin}/second`)
  expect(await page.evaluate(() => [document.cookie, localStorage.getItem('who')])).toEqual([
    '',
    null
  ])
  await page.evaluate(() => {
    document.cookie = 'who=private; max-age=3600'
    localStorage.setItem('who', 'private')
  })
  // The normal window does not see the private data either.
  expect(await normal.evaluate(() => [document.cookie, localStorage.getItem('who')])).toEqual([
    'who=normal',
    'normal'
  ])

  // Not in the history; no address bar suggestions from it.
  const visits = await ui.evaluate(() => window.teneke.historyList('', null))
  expect(visits.entries.map((entry) => entry.url)).toEqual([`${site.origin}/`])
  expect(await privateUi.evaluate(() => window.teneke.suggest('teneke'))).toEqual([])

  // Closed: a new private window starts empty.
  await app.evaluate(({ BaseWindow }) => {
    BaseWindow.getAllWindows()
      .find((win) => win.getTitle().startsWith('Gizli pencere'))
      ?.close()
  })
  await expect.poll(() => app.windows().filter((p) => p.url().includes('private=1')).length).toBe(0)
  privateUi = await openPrivate()
  await typeAddress(privateUi, `${site.origin}/tall`)
  page = await pageAt(app, `${site.origin}/tall`)
  expect(await page.evaluate(() => [document.cookie, localStorage.getItem('who')])).toEqual([
    '',
    null
  ])
})

test('the private window has the same protections: blocker and its own permission answers', async () => {
  // The normal window allows notifications for the site, for good.
  await typeAddress(ui, `${site.origin}/ask`)
  const normal = await pageAt(app, `${site.origin}/ask`)
  await normal.click('#notify')
  const bar = ui.getByRole('alert', { name: 'Site izni sorusu' })
  await bar.getByRole('button', { name: 'Her zaman izin ver', exact: true }).click()
  await expect
    .poll(() => normal.evaluate(() => (window as unknown as { notify?: string }).notify))
    .toBe('granted')

  const privateUi = await openPrivate()
  // The ad blocker works in the private window too.
  await typeAddress(privateUi, `${site.origin}/ads?private`)
  const ads = await pageAt(app, `${site.origin}/ads?private`)
  await ads.waitForLoadState('load')
  await expect
    .poll(() =>
      ads.evaluate(() => getComputedStyle(document.querySelector('.ad-banner') as Element).display)
    )
    .toBe('none')
  expect(await ads.evaluate(() => window.trackerRan)).toBeUndefined()

  // The normal window's answer does not carry over: the private window asks.
  await typeAddress(privateUi, `${site.origin}/ask?private`)
  const asking = await pageAt(app, `${site.origin}/ask?private`)
  await asking.click('#notify')
  await expect(privateUi.getByRole('alert', { name: 'Site izni sorusu' })).toBeVisible()
  expect(await asking.evaluate(() => (window as unknown as { notify?: string }).notify)).toBe(
    'asking'
  )

  // Same identity as the normal window (one browser to sites).
  const agents = await app.evaluate(
    ({ webContents }, urls) =>
      urls.map((url) =>
        webContents
          .getAllWebContents()
          .find((w) => w.getURL() === url)
          ?.getUserAgent()
      ),
    [`${site.origin}/ask`, `${site.origin}/ask?private`]
  )
  expect(agents[0]).toBeTruthy()
  expect(agents[1]).toBe(agents[0])
})

test('the private window is never part of the restored session', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'teneke-private-session-'))
  await app.close()
  app = await launchApp({ profile })
  try {
    ui = await uiPage(app)
    await typeAddress(ui, `${site.origin}/second`)
    await expect.poll(() => tabUrl(app)).toBe(`${site.origin}/second`)
    const privateUi = await openPrivate()
    await typeAddress(privateUi, `${site.origin}/tall`)
    await expect.poll(() => persistent(`${site.origin}/tall`)).toEqual([false])
    await app.close()

    app = await launchApp({ profile })
    ui = await uiPage(app)
    await ui.evaluate(() => {
      window.teneke.onTabList((list) => {
        window.__tabList = list
      })
    })
    await expect
      .poll(async () => (await ui.evaluate(() => window.__tabList))?.tabs.map((tab) => tab.url))
      .toEqual([`${site.origin}/second`])
    expect(app.windows().filter((page) => page.url().includes('private=1'))).toHaveLength(0)
  } finally {
    await app.close()
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    } catch (error) {
      console.warn('Could not remove test profile:', error)
    }
  }
})
