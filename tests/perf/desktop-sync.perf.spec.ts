/**
 * TT-7909: times an offline backlog reaching the server on desktop (Electron)
 * after an online session lost its connection, through the per-item path
 * (Orbit queue replay) and through the queue-built ITF (TT-7912/TT-7913),
 * each forced regardless of N. Takes made while the network is down go to
 * the Pending Uploads list on desktop (not into Orbit), so on both paths they
 * are sent with the dialog's "Retry all", which is how desktop sends them.
 *
 * The renderer is loaded from the web dev server (VITE_DEV_SERVER_URL, which
 * the unpackaged build honours) so the harness can reach the app's modules.
 * Needs `npm run build` (for dist-electron/main.js) and the dev server:
 * `cd web; npx vite --port 5183 --strictPort`.
 * Run: `npm run test:perf -- desktop-sync`.
 */
import {
  test,
  _electron as electron,
  type CDPSession,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { closeApp, launchEnv, MAIN_JS, type LaunchedApp } from '../e2e/helpers';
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
  setNetwork,
  teamCard,
  waitQueueEmpty,
  type SyncPath,
} from './syncHarness';
import { closeDialogs, measure } from './measure';

const stamp = Date.now().toString(36);
const TEAM = `TT-7909 desktop ${stamp}`;
const PATHS = (process.env.PERF_PATHS ?? 'perItem,itf').split(
  ','
) as SyncPath[];

let launched: LaunchedApp;
let page: Page;
let cdp: CDPSession;
let tokens: TokenWatcher;
let requests: RequestLog;
let projectCount = 0;

const isRenderer = (p: Page) => p.url().startsWith(WEB_URL);
const isAuth0 = (p: Page) => p.url().includes('auth0.com');

async function waitForWindow(
  app: ElectronApplication,
  pred: (p: Page) => boolean,
  ms: number,
  not?: Page
) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const w = app.windows().find((p) => pred(p) && p !== not && !p.isClosed());
    if (w) return w;
    await new Promise((r) => setTimeout(r, 250));
  }
  return undefined;
}

/** tests/e2e/helpers.ts loginToTeamScreen, for a renderer on the dev server. */
async function launchAndLogin(): Promise<void> {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apm-perf-'));
  const app = await electron.launch({
    args: [MAIN_JS, `--user-data-dir=${profileDir}`],
    env: { ...launchEnv(), VITE_DEV_SERVER_URL: `${WEB_URL}/` },
  });
  launched = { app, profileDir };
  await installPathOverride(app.context());
  const welcome = await waitForWindow(app, isRenderer, 60_000);
  if (!welcome) throw new Error('renderer window should open');
  await welcome
    .locator('#adminonline')
    .waitFor({ state: 'visible', timeout: 60_000 });
  await welcome.evaluate(() => localStorage.removeItem('goingOnline'));
  await welcome.locator('#adminonline').click();
  let authed: Page | undefined;
  let auth0: Page | undefined;
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline && !auth0 && !authed) {
    auth0 = app.windows().find((p) => isAuth0(p) && !p.isClosed());
    authed = app
      .windows()
      .find((p) => isRenderer(p) && p !== welcome && !p.isClosed());
    if (!auth0 && !authed) await new Promise((r) => setTimeout(r, 250));
  }
  if (auth0) {
    await auth0.waitForLoadState('domcontentloaded').catch(() => {});
    await auth0
      .getByRole('link', { name: 'Log In' })
      .click({ timeout: 10_000 })
      .catch(() => {});
    const user = auth0
      .locator('input[name="username"], input[name="email"]')
      .first();
    await user.waitFor({ state: 'visible', timeout: 30_000 });
    await user.fill(credentials.username);
    await auth0.locator('input[name="password"]').fill(credentials.password);
    await auth0.locator('button[type="submit"]').first().click();
    authed = await waitForWindow(app, isRenderer, 60_000, welcome);
  }
  if (!authed) throw new Error('an authenticated renderer window should open');
  page = authed;
  page.on('dialog', (d) => d.dismiss().catch(() => {}));
  tokens = new TokenWatcher(page);
  requests = new RequestLog(page);
  cdp = await page.context().newCDPSession(page);
  await page.getByText('Personal Audio Projects').waitFor({ timeout: 180_000 });
}

async function goHome(): Promise<void> {
  // A Pending Uploads dialog or an ITF change report left open.
  await closeDialogs(page);
  if (
    await page
      .getByText('Personal Audio Projects')
      .isVisible()
      .catch(() => false)
  )
    return;
  await page.getByRole('button', { name: 'Home' }).first().click();
  await page.getByText('Personal Audio Projects').waitFor({ timeout: 60_000 });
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

test.describe('TT-7909 desktop: per-item vs queue-built ITF', () => {
  test.beforeAll(async () => {
    test.setTimeout(600_000);
    await launchAndLogin();
    await createTeam(page, TEAM);
  });

  test.afterAll(async () => {
    test.setTimeout(600_000);
    try {
      await setNetwork(cdp, { offline: false, throttled: false }).catch(
        () => {}
      );
      await deleteTeam(TEAM);
    } catch (err) {
      console.warn('cleanup retry with a fresh app:', err);
      await closeApp(launched);
      await launchAndLogin();
      await deleteTeam(TEAM);
    } finally {
      await closeApp(launched);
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
                  platform: 'desktop',
                  page,
                  cdp,
                  tokens,
                  requests,
                  team: TEAM,
                  project: `Perf ${stamp} ${++projectCount}`,
                  goHome,
                  sendTakes: retryAllPendingUploads,
                },
                syncPath,
                takes,
                condition,
                run
              );
            } catch (err) {
              await page
                .screenshot({
                  path: `playwright-results/perf/fail-desktop-${syncPath}-${takes}-${condition}-${run}.png`,
                })
                .catch(() => {});
              throw err;
            }
          });
});

/** Team screen → Pending Uploads → Retry all, once the app sees it is online. */
async function retryAllPendingUploads(): Promise<void> {
  try {
    const retryAll = page
      .getByRole('dialog')
      .getByRole('button', { name: /retry all/i });
    if (!(await retryAll.isVisible().catch(() => false))) {
      await goHome();
      await closeDialogs(page);
      await page.locator('#teamActPendingUploads').click();
    }
    await retryAll.waitFor({ state: 'visible', timeout: 30_000 });
    const deadline = Date.now() + 120_000;
    while (Date.now() < deadline && !(await retryAll.isEnabled())) {
      await new Promise((r) => setTimeout(r, 250));
    }
    await retryAll.click();
  } catch (err) {
    console.warn('Retry all failed:', err);
  }
}
