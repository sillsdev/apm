/**
 * TT-7904 risk 03 (PR #963 / #965, known gap in docs/offline-sync.md):
 * Cloud-backed Local Media Blobs are kept after the user switches projects
 * through the home screen.
 *
 * Normal work: record in one project, then click the logo and open another
 * project's card. goHome clears `project` first, so
 * useEvictLocalMediaOnProjectSwitch sees '' → B, never A → B, and evicts
 * nothing. Nothing else bounds the store (no startup or LRU eviction), so
 * every take recorded or played stays on the device.
 *
 * A FAILURE of this spec demonstrates the user-facing bug: the device keeps
 * every recording, and browser storage grows until saves start failing.
 * See docs/tt-7904-user-facing-risks.md.
 *
 * Run: `npm run test:e2e-web -- tt-7904-risk-03`
 */
import { expect, test, type Page } from '@playwright/test';
import {
  clickProjectCard,
  goHomeScreen,
  listLocalMediaBlobs,
  openRecord,
  projectIdOf,
  waitForServerIds,
} from './offlineHelpers';
import {
  createPersonalProjectWithPassage,
  ensureSpeaker,
  loginWeb,
  recordAndPause,
  recordSave,
} from './webHelpers';

const stamp = Date.now().toString(36);

test('switching projects through the home screen frees the last one’s copies', async ({
  page,
}) => {
  test.setTimeout(540_000);
  const projectA = `TT-7904 r03 A ${stamp}`;
  const projectB = `TT-7904 r03 B ${stamp}`;
  await loginWeb(page);
  await createPersonalProjectWithPassage(page, projectB);
  await goHomeScreen(page);
  await createPersonalProjectWithPassage(page, projectA);
  await waitForServerIds(page);
  const aId = await projectIdOf(page, projectA);

  await openRecord(page);
  await ensureSpeaker(page, 'TT-7904 Speaker');
  await recordAndPause(page);
  await recordSave(page).click();
  const cloudBackedOfA = async () =>
    (await listLocalMediaBlobs(page)).filter(
      (b) => b.projectId === aId && b.status === 'cloudBacked'
    );
  await expect
    .poll(async () => (await cloudBackedOfA()).length, { timeout: 60_000 })
    .toBeGreaterThan(0);
  const kept = await cloudBackedOfA();
  console.log(
    `project A copies on the device after the upload: ${kept.length} (${kept.reduce((n, b) => n + b.size, 0)} bytes)`
  );

  await goHomeScreen(page);
  await clickProjectCard(page, projectB);
  await page
    .locator('#planSheetAddSec')
    .waitFor({ state: 'visible', timeout: 60_000 });
  await page.waitForTimeout(3000);

  const left = await cloudBackedOfA();
  console.log(
    `project A copies still on the device after the switch: ${left.length}`
  );
  expect(
    left.length,
    'project A’s Cloud-backed copies after switching to B'
  ).toBe(0);

  // Copies of a project left in an earlier session (not the previous one) go
  // at the next project opened, but a row no server row backs (TT-7904 risk
  // #8) is kept.
  await seedCloudBackedRow(page, {
    key: 'r03-earlier-session',
    projectId: 'r03-other-project',
    mediafileId: 'r03-earlier-session',
  });
  await seedCloudBackedRow(page, {
    key: 'r03-unproven',
    projectId: 'r03-other-project',
  });
  await goHomeScreen(page);
  await clickProjectCard(page, projectA);
  await page
    .locator('#planSheetAddSec')
    .waitFor({ state: 'visible', timeout: 60_000 });
  await expect
    .poll(
      async () =>
        (await listLocalMediaBlobs(page))
          .filter((b) => b.projectId === 'r03-other-project')
          .map((b) => b.key),
      { timeout: 30_000 }
    )
    .toEqual(['r03-unproven']);
});

async function seedCloudBackedRow(
  page: Page,
  row: { key: string; projectId: string; mediafileId?: string }
) {
  await page.evaluate(
    (r) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('localMedia');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('blobs', 'readwrite');
          tx.objectStore('blobs').put({
            ...r,
            status: 'cloudBacked',
            blob: new Blob(['r03'], { type: 'audio/ogg' }),
            contentType: 'audio/ogg',
            size: 3,
            createdAt: Date.now(),
            retryCount: 0,
          });
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    row
  );
}
