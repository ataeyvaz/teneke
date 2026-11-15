import { defineConfig } from '@playwright/test'

// End-to-end tests launch the built Electron app (run `npm run build` first;
// `npm run test:e2e` does this for you). One worker: RAM is limited on dev machines.
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  workers: 1,
  // CI only: one retry. Measured 2026-11-16: under load ~1-3 of ~130 tests
  // time out while Playwright attaches to a new page (the browser's own log
  // shows the page loading normally). A retried test is still reported as
  // "flaky", so a real regression (failing twice) stays red.
  retries: process.env['CI'] ? 1 : 0,
  reporter: [['list']]
})
