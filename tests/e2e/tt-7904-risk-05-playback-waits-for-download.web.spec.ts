/**
 * TT-7904 risk 05 (PR #963): web downloads a whole recording before the
 * sheet's play button starts it.
 *
 * Normal work: on a slow link, press play on a passage whose take this
 * device has no copy of (a teammate's recording, or after the copy was
 * cleared). Since #963 the native players wait for fetchWebUrl to download
 * the file into a Local Media Blob; before, <audio src> streamed the signed
 * URL and started at once.
 *
 * The spec times the sheet play button against streaming the same file
 * straight from its URL. A FAILURE demonstrates the user-facing delay.
 * TT-8034: the take streams, then its device copy is saved once playback
 * stops, and plays offline next time. See docs/tt-7904-user-facing-risks.md.
 *
 * Run: `npm run test:e2e-web -- tt-7904-risk-05`
 */
import { expect, test, type Page } from '@playwright/test';
import {
  apiGetJson,
  createPersonalProjectWithPassage,
  ensureSpeaker,
  loginWeb,
  listPassageMedia,
  liveMedia,
  passageIdFromUrl,
  recordSave,
} from './webHelpers';
import {
  clickProjectCard,
  goHomeScreen,
  listLocalMediaBlobs,
  openRecord,
  projectIdOf,
  waitForServerIds,
} from './offlineHelpers';

const stamp = Date.now().toString(36);
const RECORD_SECONDS = 60;
/** A slow field link: 500 kbps down, 150 ms. */
const SLOW = {
  offline: false,
  latency: 150,
  downloadThroughput: 500_000 / 8,
  uploadThroughput: 250_000 / 8,
};
const FAST = {
  offline: false,
  latency: 0,
  downloadThroughput: -1,
  uploadThroughput: -1,
};
const OFFLINE = { ...FAST, offline: true };

async function deleteDeviceCopies(page: Page, projectId: string) {
  await page.evaluate(
    (pid) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('localMedia');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('blobs', 'readwrite');
          const store = tx.objectStore('blobs');
          const all = store.getAll();
          all.onsuccess = () => {
            for (const r of all.result as Array<{
              key: string;
              projectId: string;
            }>)
              if (r.projectId === pid) store.delete(r.key);
          };
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    projectId
  );
}

/** ms from clicking the sheet's play button until its audio is playing.
 * Watches every media element, in the page or not (wavesurfer's is not). */
async function sheetPlayStartMs(page: Page): Promise<number> {
  await page.evaluate(() => {
    const w = window as unknown as { __playing?: number; __wrapped?: boolean };
    w.__playing = undefined;
    if (w.__wrapped) return;
    w.__wrapped = true;
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      this.addEventListener('timeupdate', (e) => {
        const el = e.currentTarget as HTMLMediaElement;
        if (el.currentTime > 0 && w.__playing === undefined)
          w.__playing = performance.now();
      });
      return play.call(this);
    };
  });
  const play = page.locator('#planAudPlayStop:not([disabled])').first();
  await play.waitFor({ state: 'visible', timeout: 60_000 });
  const t0 = await page.evaluate(() => performance.now());
  await play.click();
  await page.waitForFunction(
    () => (window as unknown as { __playing?: number }).__playing !== undefined,
    null,
    { timeout: 120_000, polling: 50 }
  );
  const ms = Math.round(
    (await page.evaluate(
      () => (window as unknown as { __playing: number }).__playing
    )) - t0
  );
  console.log(`sheet play started after ${ms} ms`);
  await play.click().catch(() => {});
  return ms;
}

/** ms for an <audio> streaming the same file from its signed URL. */
async function streamStartMs(page: Page, url: string): Promise<number> {
  return page.evaluate(async (u) => {
    const a = new Audio();
    a.muted = true;
    const t0 = performance.now();
    await new Promise<void>((resolve, reject) => {
      a.addEventListener('timeupdate', () => a.currentTime > 0 && resolve());
      a.addEventListener('error', () => reject(new Error('stream error')));
      a.src = u;
      void a.play().catch(reject);
    });
    a.pause();
    return Math.round(performance.now() - t0);
  }, url);
}

test('the sheet play button starts a take without waiting for the whole file', async ({
  page,
}) => {
  test.setTimeout(420_000);
  const projectName = `TT-7904 r05 ${stamp}`;
  await loginWeb(page);
  await createPersonalProjectWithPassage(page, projectName);
  await waitForServerIds(page);
  const projectId = await projectIdOf(page, projectName);

  await openRecord(page);
  await ensureSpeaker(page, 'TT-7904 Speaker');
  const passageId = passageIdFromUrl(page);
  const rec = page.locator('[aria-label="record"]:visible').first();
  await rec.click();
  await page.waitForTimeout(RECORD_SECONDS * 1000);
  await rec.click();
  await expect(recordSave(page)).toBeEnabled({ timeout: 30_000 });
  await recordSave(page).click();
  await expect
    .poll(
      async () =>
        (await listLocalMediaBlobs(page)).filter(
          (b) => b.projectId === projectId && b.status === 'cloudBacked'
        ).length,
      { timeout: 120_000 }
    )
    .toBeGreaterThan(0);
  const size = (await listLocalMediaBlobs(page)).find(
    (b) => b.projectId === projectId
  )?.size;
  console.log(`take: ${RECORD_SECONDS} s, ${size} bytes`);

  const [take] = liveMedia(await listPassageMedia(page, passageId));
  expect(take, 'the take is on the server').toBeTruthy();
  const fileUrl = (
    await apiGetJson<{ data?: { attributes?: { 'audio-url'?: string } } }>(
      page,
      `/api/mediafiles/${take.id}/fileurl`
    )
  ).data?.attributes?.['audio-url'];
  expect(fileUrl, `signed URL for mediafile ${take.id}`).toBeTruthy();

  // A device without its own copy, on a slow link.
  await deleteDeviceCopies(page, projectId);
  await goHomeScreen(page);
  await clickProjectCard(page, projectName);
  await page
    .locator('#planSheetAddSec')
    .waitFor({ state: 'visible', timeout: 60_000 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', SLOW);

  const streamMs = await streamStartMs(page, fileUrl as string);
  console.log(`streaming the signed URL started after ${streamMs} ms`);
  const appMs = await sheetPlayStartMs(page);

  // Soft, so one run also shows whether the device copy is saved and plays.
  expect
    .soft(appMs, `sheet play start (stream: ${streamMs} ms) on a 500 kbps link`)
    .toBeLessThan(streamMs + 2000);

  // Leaving the sheet stops playback, which saves the device copy.
  await cdp.send('Network.emulateNetworkConditions', FAST);
  await goHomeScreen(page);
  await expect
    .poll(
      async () =>
        (await listLocalMediaBlobs(page)).filter(
          (b) => b.projectId === projectId && b.status === 'cloudBacked'
        ).length,
      { timeout: 60_000, message: 'device copy saved after the stream' }
    )
    .toBeGreaterThan(0);

  await clickProjectCard(page, projectName);
  await page
    .locator('#planSheetAddSec')
    .waitFor({ state: 'visible', timeout: 60_000 });
  await cdp.send('Network.emulateNetworkConditions', OFFLINE);
  const offlineMs = await sheetPlayStartMs(page);
  await cdp.send('Network.emulateNetworkConditions', FAST);
  console.log(
    `offline play from the device copy started after ${offlineMs} ms`
  );
  expect(offlineMs, 'offline play from the device copy').toBeLessThan(5000);
});
