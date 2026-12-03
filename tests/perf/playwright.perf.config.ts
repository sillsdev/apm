import { defineConfig } from '@playwright/test';

/**
 * TT-7909 sync measurement harness. Slow and creates real data on the dev
 * server, so it is kept out of the default `npm run test:e2e` run (whose
 * testDir is tests/e2e). Run with `npm run test:perf`; see tests/perf/README
 * section in docs/compare-itf-indexedDbSync.md.
 */
export default defineConfig({
  testDir: '.',
  testMatch: /.*\.perf\.spec\.ts/,
  timeout: 60 * 60_000,
  workers: 1,
  retries: 0,
  reporter: 'list',
  outputDir: '../../playwright-results/perf',
  // The web runs use the installed Chrome (no Playwright browser download).
  use: { channel: 'chrome', headless: true, actionTimeout: 60_000 },
});
