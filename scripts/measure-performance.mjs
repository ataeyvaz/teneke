// The callbacks passed to ui.evaluate() run in the browser UI page, where `window` exists.
/* global window */
// Startup time and memory of the built app (run `electron-vite build` first;
// `npm run perf` does). Offline and repeatable:
//  - a throw-away profile; a local test page is set as the home page in a
//    warm-up run (which also lets the ad blocker fetch its lists, if online),
//  - then RUNS measured starts: window shown, browser UI loaded, first page
//    loaded; memory (all processes) with 1 tab and with 5 tabs.
// Report: console + test-results/perf/perf-<date>.json (medians).

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron } from '@playwright/test'

const RUNS = Number(process.env.PERF_RUNS ?? 3)
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const server = createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
  res.end(
    `<!doctype html><title>Perf ${req.url}</title><h1>${req.url}</h1><p>${'lorem ipsum '.repeat(200)}</p>`
  )
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const origin = `http://127.0.0.1:${server.address().port}`
const profile = mkdtempSync(join(tmpdir(), 'teneke-perf-'))

async function launch() {
  const started = performance.now()
  const app = await electron.launch({ args: ['.', `--user-data-dir=${profile}`], timeout: 30_000 })
  return { app, started }
}

async function findPage(app, predicate) {
  for (let i = 0; i < 300; i++) {
    const page = app.windows().find((p) => predicate(p.url()))
    if (page) return page
    await wait(20)
  }
  throw new Error('page did not appear')
}

/**
 * Memory of all Teneke processes (MB). "private" is what each process uses
 * on its own (what Chrome's task manager shows); "workingSet" also counts
 * shared system libraries once per process, so it overstates the total.
 */
async function memory(app) {
  const metrics = await app.evaluate(({ app }) =>
    app.getAppMetrics().map((m) => ({
      type: m.type,
      ws: m.memory.workingSetSize,
      priv: m.memory.privateBytes ?? 0
    }))
  )
  const byType = {}
  for (const m of metrics) byType[m.type] = (byType[m.type] ?? 0) + m.priv / 1024
  const sum = (key) => Math.round(metrics.reduce((total, m) => total + m[key], 0) / 1024)
  return {
    private: sum('priv'),
    workingSet: sum('ws'),
    processes: metrics.length,
    byType: roundAll(byType)
  }
}

const roundAll = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v)]))
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

const pageLoaded = (app, url) =>
  app.evaluate(
    ({ webContents }, url) =>
      webContents.getAllWebContents().some((w) => w.getURL() === url && !w.isLoading()),
    url
  )

try {
  // Warm-up: home page = local page; ad blocker lists may download.
  {
    const { app } = await launch()
    const ui = await findPage(app, (u) => u.startsWith('app://ui/'))
    await ui.evaluate((home) => window.teneke.setSetting('homepage', home), `${origin}/`)
    // PERF_SETTINGS='{"adBlocker":{"enabled":false,"allowedSites":[]}}' compares variants.
    for (const [key, value] of Object.entries(JSON.parse(process.env.PERF_SETTINGS ?? '{}'))) {
      const ok = await ui.evaluate(([k, v]) => window.teneke.setSetting(k, v), [key, value])
      if (!ok) throw new Error(`setting ${key} refused`)
    }
    await wait(Number(process.env.PERF_WARMUP_MS ?? 30_000))
    await app.close()
  }

  const runs = []
  for (let run = 1; run <= RUNS; run++) {
    const { app, started } = await launch()
    await app.firstWindow()
    const tWindow = performance.now() - started
    const ui = await findPage(app, (u) => u.startsWith('app://ui/'))
    await ui.waitForLoadState('load')
    const tUi = performance.now() - started
    while (!(await pageLoaded(app, `${origin}/`))) await wait(20)
    const tFirstPage = performance.now() - started
    await wait(3000)
    const oneTab = await memory(app)
    for (let i = 1; i <= 4; i++) {
      await ui.evaluate(() => window.teneke.newTab())
      await ui.evaluate((url) => window.teneke.navigate(url), `${origin}/page${i}`)
      while (!(await pageLoaded(app, `${origin}/page${i}`))) await wait(20)
    }
    await wait(3000)
    const fiveTabs = await memory(app)
    await app.close()
    runs.push({ tWindow, tUi, tFirstPage, oneTab, fiveTabs })
    console.log(
      `run ${run}: window ${tWindow.toFixed(0)} ms, UI ${tUi.toFixed(0)} ms, first page ${tFirstPage.toFixed(0)} ms, ` +
        `memory (private) 1 tab ${oneTab.private} MB, 5 tabs ${fiveTabs.private} MB ` +
        `(working set ${oneTab.workingSet} / ${fiveTabs.workingSet} MB, ${fiveTabs.processes} processes)`
    )
  }

  const report = {
    date: new Date().toISOString(),
    runs: RUNS,
    medians: {
      windowShownMs: Math.round(median(runs.map((r) => r.tWindow))),
      uiLoadedMs: Math.round(median(runs.map((r) => r.tUi))),
      firstPageLoadedMs: Math.round(median(runs.map((r) => r.tFirstPage))),
      privateMemoryOneTabMb: median(runs.map((r) => r.oneTab.private)),
      privateMemoryFiveTabsMb: median(runs.map((r) => r.fiveTabs.private)),
      workingSetOneTabMb: median(runs.map((r) => r.oneTab.workingSet)),
      workingSetFiveTabsMb: median(runs.map((r) => r.fiveTabs.workingSet))
    },
    lastRun: runs.at(-1)
  }
  mkdirSync(join('test-results', 'perf'), { recursive: true })
  const file = join('test-results', 'perf', `perf-${report.date.slice(0, 10)}.json`)
  writeFileSync(file, JSON.stringify(report, null, 2))
  console.log('\nMedians:', report.medians)
  console.log(
    'Private memory by process type (last run, 5 tabs, MB):',
    report.lastRun.fiveTabs.byType
  )
  console.log(`Report: ${file}`)
} finally {
  server.close()
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
