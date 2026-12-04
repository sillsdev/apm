import { test, expect, Page, Request } from '@playwright/test';
import path from 'path';
import dotenv from 'dotenv';
import {
  launchApp,
  closeApp,
  loginToTeamScreen,
  waitForOrbitQueueEmpty,
  getRemoteQueueLength,
  deleteTeamsMatching,
  renameTeamTimes,
  logImportResponses,
  LaunchedApp,
} from './helpers';

// Mirror Vite's env loading order, same as electron.spec.ts.
dotenv.config({ path: path.join(__dirname, '../../web/.env.local') });
dotenv.config({
  path: path.join(__dirname, '../../web/.env.development.local'),
  override: true,
});

const credentials = {
  username: process.env.VITE_TEST_EMAIL1 ?? '',
  password: process.env.VITE_TEST_PW1 ?? '',
};
const API_HOST = (process.env.VITE_HOST ?? '').replace(/\/$/, '');
const stamp = Date.now().toString(36);

/**
 * TT-7913: N for this build. Once the app sees the network is down, its edit
 * buttons go disabled, so a spec can't queue CATCH_UP_THRESHOLD edits through
 * the UI. The ITF path is exercised with an e2e build that lowers N:
 * `VITE_E2E_CATCH_UP_THRESHOLD=2 npm run build` (release builds never set it).
 */
const E2E_N = Number(process.env.VITE_E2E_CATCH_UP_THRESHOLD ?? '0');
const TEAM = `TT-7911 ${stamp}`;
const TEAM_RENAMED = `TT-7911 renamed ${stamp}`;
const PROJECT = `Itf ${stamp}`;
const PROJECT_RENAMED = `Itf renamed ${stamp}`;

const teamCard = (page: Page, name: string) =>
  page.locator('#TeamItem').filter({ hasText: name });

/** Same steps as electron.spec.ts: a scripture project with one passage. */
async function createProjectWithPassage(page: Page) {
  await teamCard(page, TEAM).locator('[id^="teamAdd-"]').click();
  await page.locator('#projectSettings').waitFor({ state: 'visible' });
  await page.locator('#project-name').fill(PROJECT);
  await page.getByRole('radio', { name: 'Scripture' }).click();
  await page.locator('#lang-bcp47').click();
  const languagePicker = page.locator('#LanguagePicker');
  await languagePicker.waitFor({ state: 'visible' });
  await languagePicker.locator('#language').fill('en');
  await languagePicker
    .getByRole('button', { name: /^English/ })
    .first()
    .click();
  await languagePicker.getByRole('button', { name: 'Save' }).click();
  await languagePicker.waitFor({ state: 'hidden' });
  await page.locator('#primaryAction').click();

  await page
    .locator('#planSheetAddSec')
    .waitFor({ state: 'visible', timeout: 30_000 });
  await page.locator('#planSheetAddSec').click();
  await page.locator('#secEnd').click();
  const bookCell = page.locator('td.book.pass').first();
  await bookCell.waitFor({ state: 'visible', timeout: 10_000 });
  await bookCell.dblclick();
  await page.waitForTimeout(300);
  await page.keyboard.type('g');
  await page.waitForTimeout(300);
  await page.keyboard.press('Tab');
  await page.waitForTimeout(300);
  await page.keyboard.press('Tab');
  await page.waitForTimeout(300);
  await page.keyboard.type('1:1');
  await page.waitForTimeout(300);
  await page.keyboard.press('Enter');
  const saveButton = page.locator('#planSheetSave');
  await expect(saveButton).toBeEnabled({ timeout: 10_000 });
  await saveButton.click();
  await waitForOrbitQueueEmpty(page, 'remote', 60_000);
}

async function renameProject(page: Page, to: string) {
  const card = teamCard(page, TEAM_RENAMED);
  await card.locator('#projectMenu').first().click();
  await page.locator('#projMenuSettings:visible').click();
  await page.locator('#projectSettings').waitFor({ state: 'visible' });
  await page.locator('#project-name').fill(to);
  await page.locator('#primaryAction').click();
  await page.locator('#projectSettings').waitFor({ state: 'hidden' });
}

/** Longer than updateError's longest retry backoff (30 s). */
const EDGE_HIDDEN_MS = 35_000;

const needItfSyncFlag = (page: Page) =>
  page.evaluate(() => localStorage.getItem('needItfSync'));

test.describe('TT-7911 desktop sends an ITF when the connection comes back', () => {
  test.afterAll(async () => {
    test.setTimeout(240_000);
    await deleteTeamsMatching(stamp, credentials);
  });

  test('offline edits reach the server through an ITF on reconnect, without a restart', async () => {
    test.setTimeout(600_000);
    test.skip(
      E2E_N < 2,
      'needs an e2e build: VITE_E2E_CATCH_UP_THRESHOLD=2 npm run build'
    );
    expect(API_HOST, 'VITE_HOST must be set').not.toBe('');

    let launched: LaunchedApp = await launchApp();
    try {
      const page = await loginToTeamScreen(launched, credentials);
      await expect(page.getByText('Personal Audio Projects')).toBeVisible({
        timeout: 60_000,
      });

      // 1. Online: a team with a project (offline-available on desktop) and
      //    a saved passage, so the ITF has changes to carry.
      await page.locator('#TeamActAdd').click();
      await page.locator('#teamDialog').waitFor({ state: 'visible' });
      await page.locator('#teamName').fill(TEAM);
      await page.locator('#teamCommit').click();
      await teamCard(page, TEAM).waitFor({ state: 'visible', timeout: 60_000 });
      await waitForOrbitQueueEmpty(page, 'remote', 90_000);
      await createProjectWithPassage(page);
      await page.getByRole('button', { name: 'Home' }).first().click();
      await teamCard(page, TEAM).waitFor({ state: 'visible', timeout: 30_000 });
      expect(await needItfSyncFlag(page)).toBeNull();

      // 2. The API stops answering, all but AmIOnline, so the app does not
      //    notice yet and keeps the team settings (online-only once it does)
      //    open for the edits below.
      const amIOnline = (url: URL) =>
        url.href.startsWith(`${API_HOST}/api/AmIOnline`);
      await page.route(
        (url) => url.href.startsWith(API_HOST) && !amIOnline(url),
        (route) => route.abort('internetdisconnected')
      );

      // 3. Edit while the network is down: team renames and a project
      //    rename, N edits, so the backlog takes the ITF (R2). TT-7913 (R1/R3):
      //    all are queued, travel in the ITF built from the queue, and leave
      //    the queue once it is confirmed.
      // With the project rename, N edits.
      await renameTeamTimes(page, TEAM, TEAM_RENAMED, Math.max(1, E2E_N - 1));
      await renameProject(page, PROJECT_RENAMED);
      await expect
        .poll(() => getRemoteQueueLength(page), { timeout: 15_000 })
        .toBeGreaterThanOrEqual(E2E_N);

      // 3b. Now the whole network drops: session-level emulation plus
      //     page.route, as in queue-restart.spec.ts.
      await launched.app.evaluate(({ session }) =>
        session.defaultSession.enableNetworkEmulation({ offline: true })
      );
      await page.unrouteAll();
      await page.route(`${API_HOST}/**`, (route) =>
        route.abort('internetdisconnected')
      );
      const browserOnLine = await page.evaluate(() => navigator.onLine);
      console.log(`navigator.onLine while emulated offline: ${browserOnLine}`);

      // 4. Nobody switches to offline mode. The app notices the drop itself:
      //    DataChanges.updateBusy polls useCheckOnline every 5s while the
      //    queue is not empty; AmIOnline fails, `connected` goes true→false,
      //    and markNeedItfSyncOnDisconnect sets needItfSync (TT-7905).
      await expect
        .poll(() => needItfSyncFlag(page), { timeout: 60_000 })
        .toBe('true');

      // 5. The network comes back, but the app does not notice yet: AmIOnline
      //    keeps failing for longer than updateError's longest retry backoff
      //    (30 s). navigator.onLine stays true under session emulation, so
      //    retry timers were running for the failed edits. Without the hold
      //    taken at the disconnect (TT-7911), a timer firing in this window
      //    would send the queued edits directly and the ITF would then send
      //    the project rename again.
      const sent: string[] = [];
      const onRequest = (r: Request) => {
        if (r.url().startsWith(API_HOST))
          sent.push(`${r.method()} ${r.url().slice(API_HOST.length)}`);
      };
      page.on('request', onRequest);
      // TT-7913: what the server answers the queue-built ITF with.
      const onResponse = logImportResponses(API_HOST);
      page.on('response', onResponse);
      const isAmIOnline = (url: URL) =>
        url.href.startsWith(`${API_HOST}/api/AmIOnline`);
      await page.unroute(`${API_HOST}/**`);
      await page.route(isAmIOnline, (route) =>
        route.abort('internetdisconnected')
      );
      await launched.app.evaluate(({ session }) =>
        session.defaultSession.enableNetworkEmulation({ offline: false })
      );
      await page.waitForTimeout(EDGE_HIDDEN_MS);
      const patchesBeforeEdge = sent.filter((s) => s.startsWith('PATCH '));
      console.log(
        `PATCHes while the reconnect was unnoticed: ${patchesBeforeEdge.length}`
      );
      expect(patchesBeforeEdge).toEqual([]);
      expect(await getRemoteQueueLength(page)).toBeGreaterThan(0);

      // 6. The reconnect is noticed and the ITF runs in this session:
      //    progress, then success.
      await page.unroute(isAmIOnline);
      const status = page.locator('#itfReconnectStatus');
      await expect(status).toBeVisible({ timeout: 60_000 });
      await expect(status).toContainText('have been sent', {
        timeout: 180_000,
      });
      await waitForOrbitQueueEmpty(page, 'remote', 120_000);
      expect(await needItfSyncFlag(page)).toBeNull();
      page.off('request', onRequest);
      page.off('response', onResponse);
      console.log(`requests after reconnect:\n  ${sent.join('\n  ')}`);

      // The ITF was uploaded and imported ...
      expect(sent.some((s) => /^PUT \/api\/offlineData\/sync\//.test(s))).toBe(
        true
      );
      // ... and both renames travelled inside it (TT-7913, R1): neither was
      // sent a second time per item.
      expect(sent.some((s) => /^PATCH \/api\/organizations\//.test(s))).toBe(
        false
      );
      expect(sent.some((s) => /^PATCH \/api\/projects\//.test(s))).toBe(false);
    } finally {
      await closeApp(launched);
    }

    // 7. A fresh profile loads from the server: both edits are there.
    launched = await launchApp();
    try {
      const page = await loginToTeamScreen(launched, credentials);
      await expect(page.getByText('Personal Audio Projects')).toBeVisible({
        timeout: 60_000,
      });
      const card = teamCard(page, TEAM_RENAMED);
      await expect(card).toBeVisible({ timeout: 60_000 });
      await expect(card).toContainText(PROJECT_RENAMED, { timeout: 60_000 });
      await expect(teamCard(page, TEAM)).toHaveCount(0);
    } finally {
      await closeApp(launched);
    }
  });
});
