import { defineConfig } from '@playwright/test';

/**
 * Web Playwright specs. Kept out of `npm run test:e2e` (Electron).
 * Needs the web dev server, e.g. `cd web; npm start`.
 * Run: `npm run test:e2e-web`.
 */
export default defineConfig({
  testDir: './tests/e2e',
  testMatch: /.*\.web\.spec\.ts/,
  timeout: 180_000,
  workers: 1,
  retries: 0,
  reporter: 'list',
  outputDir: './playwright-results/web',
  use: {
    channel: 'chrome',
    headless: true,
    viewport: { width: 1600, height: 1000 },
    permissions: ['microphone'],
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    launchOptions: {
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
      ],
    },
  },
});
