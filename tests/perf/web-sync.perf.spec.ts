/**
 * TT-7909: times an offline backlog reaching the server on web, through the
 * per-item path (Upload Pending drain + Orbit queue replay) and through the
 * queue-built ITF catch-up (TT-7912/TT-7913), each forced regardless of N.
 *
 * Needs the web dev server: `cd web; npx vite --port 5183 --strictPort`.
 * Run: `npm run test:perf -- web-sync` (PERF_SIZES, PERF_CONDITIONS,
 * PERF_PATHS, PERF_RUNS).
 */
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type CDPSession,
  type Page,
} from '@playwright/test';
import {
  CONDITIONS,
  RUNS,
  SIZES,
  TIMEOUT_MIN,
  TokenWatcher,
  RequestLog,
  WEB_URL,
  createTeam,
  credentials,
  installPathOverride,
  teamCard,
  waitQueueEmpty,
  type SyncPath,
} from './syncHarness';
import { closeDialogs, measure } from './measure';

const stamp = Date.now().toString(36);
const TEAM = `TT-7909 web ${stamp}`;
const PATHS = (process.env.PERF_PATHS ?? 'perItem,itf').split(
  ','
) as SyncPath[];

let context: BrowserContext;
let page: Page;
let cdp: CDPSession;
let tokens: TokenWatcher;
let requests: RequestLog;
let projectCount = 0;

async function loginWeb(browser: Browser): Promise<void> {
  context = await browser.newContext();
  await installPathOverride(context);
  page = await context.newPage();
  page.on('dialog', (d) => d.dismiss().catch(() => {}));
  tokens = new TokenWatcher(page);
  requests = new RequestLog(page);
  cdp = await context.newCDPSession(page);
  await page.goto(`${WEB_URL}/`, { waitUntil: 'commit' });
  // The app may pass through /access before Auth0; a navigation aborted on the
  // way is not a failure.
  await expect
    .poll(() => page.url(), { timeout: 60_000 })
    .toMatch(/auth0\.com/);
  const email = page
    .locator('input[name="email"], input[name="username"]')
    .first();
  await email.waitFor({ state: 'visible', timeout: 30_000 });
  await email.fill(credentials.username);
  await page.locator('input[name="password"]').fill(credentials.password);
  await page
    .locator('button[type="submit"], .auth0-lock-submit')
    .first()
    .click();
  await page.waitForURL((u) => u.href.startsWith(WEB_URL), { timeout: 60_000 });
  await page.getByText('Personal Audio Projects').waitFor({ timeout: 120_000 });
}

async function goHome(): Promise<void> {
  if (
    await page
      .getByText('Personal Audio Projects')
      .isVisible()
      .catch(() => false)
  )
    return;
  // A dialog (e.g. the ITF change report) can cover the Home button.
  await closeDialogs(page);
  const home = page.getByRole('button', { name: 'Home' }).first();
  if (await home.isVisible().catch(() => false)) {
    await home.click({ timeout: 15_000 }).catch(() => {});
  }
  if (
    !(await page
      .getByText('Personal Audio Projects')
      .waitFor({ timeout: 20_000 })
      .then(() => true)
      .catch(() => false))
  ) {
    // The app may redirect while this loads; that is not a failure.
    await page.goto(`${WEB_URL}/team`, { waitUntil: 'commit' }).catch(() => {});
    await page
      .getByText('Personal Audio Projects')
      .waitFor({ timeout: 120_000 });
  }
}

async function deleteTeam(team: string): Promise<void> {
  await goHome();
  const card = teamCard(page, team);
  // isVisible() does not wait; the team list can take a moment to load.
  const exists = await card
    .waitFor({ state: 'visible', timeout: 60_000 })
    .then(() => true)
    .catch(() => false);
  if (!exists) return;
  await card.locator('#teamSettings').click();
  await page.locator('#teamDialog').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: 'Advanced' }).click();
  await page.locator('#deleteExpand').click();
  await page.locator('#alertYes').click();
  await waitQueueEmpty(page, 120_000);
}

test.describe('TT-7909 web: per-item vs queue-built ITF', () => {
  test.beforeAll(async ({ browser }) => {
    test.setTimeout(300_000);
    await loginWeb(browser);
    await createTeam(page, TEAM);
  });

  test.afterAll(async ({ browser }) => {
    test.setTimeout(600_000);
    try {
      await deleteTeam(TEAM);
    } catch (err) {
      // The page may be in a bad state after a failure: log in again.
      console.warn('cleanup retry with a fresh login:', err);
      await context.close().catch(() => {});
      await loginWeb(browser);
      await deleteTeam(TEAM);
    } finally {
      await context.close().catch(() => {});
    }
  });

  for (const takes of SIZES)
    for (const condition of CONDITIONS)
      for (const syncPath of PATHS)
        for (let run = 1; run <= RUNS; run++)
          test(`${syncPath} ${takes} takes ${condition} #${run}`, async () => {
            test.setTimeout(
              ((takes >= 500 ? 3 : 1) * TIMEOUT_MIN + 25) * 60_000
            );
            try {
              await measure(
                {
                  platform: 'web',
                  page,
                  cdp,
                  tokens,
                  requests,
                  team: TEAM,
                  project: `Perf ${stamp} ${++projectCount}`,
                  goHome,
                },
                syncPath,
                takes,
                condition,
                run
              );
            } catch (err) {
              await page
                .screenshot({
                  path: `playwright-results/perf/fail-web-${syncPath}-${takes}-${condition}-${run}.png`,
                })
                .catch(() => {});
              throw err;
            }
          });
});
