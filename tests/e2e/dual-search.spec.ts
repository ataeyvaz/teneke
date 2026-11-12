import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { DUAL_SEARCH_TEST_ENV } from '../../src/main/app/dual-search-config'
import type { TabList } from '../../src/shared/ipc'
import { launchApp, startTestSite, typeAddress, uiPage, type TestSite } from './helpers'

let site: TestSite
let app: ElectronApplication
let ui: Page

test.beforeEach(async () => {
  site = await startTestSite()
  // Offline: the two "engines" are pages of the local test site.
  app = await launchApp({
    env: {
      [DUAL_SEARCH_TEST_ENV]: JSON.stringify({
        left: `${site.origin}/fake-ddg?q=%s`,
        right: `${site.origin}/fake-google?q=%s`
      })
    }
  })
  ui = await uiPage(app)
  await ui.evaluate(() => {
    window.teneke.onTabList((list) => {
      window.__tabList = list
    })
  })
})

test.afterEach(async () => {
  await app.close().catch(() => undefined)
  await site.close()
})

function tabList(): Promise<TabList | undefined> {
  return ui.evaluate(() => window.__tabList)
}

/** Addresses of the two panes (left, right), or [] when not split. */
async function splitUrls(): Promise<string[]> {
  const list = await tabList()
  const split = list?.split
  if (!list || !split) return []
  const urlOf = (id: number): string => list.tabs.find((tab) => tab.id === id)?.url ?? ''
  return [urlOf(split.leftId), urlOf(split.rightId)]
}

const dualButton = (): ReturnType<Page['getByRole']> =>
  ui.getByRole('button', { name: 'İkili arama' })

test('off by default: a search opens only the default engine', async () => {
  await expect(dualButton()).toHaveAttribute('aria-pressed', 'false')
  // (Goes to the default engine; offline this just shows the error page.)
  await typeAddress(ui, 'kedi mama')
  await expect.poll(async () => (await tabList())?.tabs.length).toBe(1)
  await new Promise((resolve) => setTimeout(resolve, 500))
  expect((await tabList())?.tabs).toHaveLength(1)
  expect((await tabList())?.split ?? null).toBeNull()
})

test('when on, a search opens both engines side by side; a new search reuses them', async () => {
  await dualButton().click()
  await expect(dualButton()).toHaveAttribute('aria-pressed', 'true')

  await typeAddress(ui, 'kedi mama')
  await expect
    .poll(splitUrls)
    .toEqual([`${site.origin}/fake-ddg?q=kedi%20mama`, `${site.origin}/fake-google?q=kedi%20mama`])
  expect((await tabList())?.split?.dualSearch).toBe(true)

  // A second search reloads the same two panes (no extra tabs).
  await typeAddress(ui, 'köpek')
  await expect
    .poll(splitUrls)
    .toEqual([`${site.origin}/fake-ddg?q=k%C3%B6pek`, `${site.origin}/fake-google?q=k%C3%B6pek`])
  expect((await tabList())?.tabs).toHaveLength(2)

  // An address (not a search) loads normally in the focused pane only.
  await typeAddress(ui, `${site.origin}/second`)
  await expect
    .poll(splitUrls)
    .toEqual([`${site.origin}/second`, `${site.origin}/fake-google?q=k%C3%B6pek`])

  // Switching off keeps what is on screen; the next search uses one engine.
  await dualButton().click()
  await expect(dualButton()).toHaveAttribute('aria-pressed', 'false')
})

test('the switch only accepts a boolean over IPC', async () => {
  const results = await ui.evaluate(async () => {
    const set = window.teneke.setDualSearch as (value: unknown) => Promise<void>
    const out: string[] = []
    for (const value of ['true', 1, null, { on: true }]) {
      out.push(
        await set(value).then(
          () => 'accepted',
          () => 'rejected'
        )
      )
    }
    return out
  })
  expect(results).toEqual(['rejected', 'rejected', 'rejected', 'rejected'])
  expect((await tabList())?.dualSearchEnabled ?? false).toBe(false)
})
