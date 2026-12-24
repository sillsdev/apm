/**
 * TT-6586: Record-step Save, including a disconnect during the first Save.
 *
 * Autosave is not a user version. Save remaining enabled after autosave is
 * expected. These tests assert versioning: one visible Save, one new
 * permanent take after a successful Save, and no extra version or duplicate
 * originalFile after a failed Save is retried.
 *
 * Needs the web app (`cd web; npm start`) and VITE_TEST_EMAIL1 / VITE_TEST_PW1.
 * Run: `npm run test:e2e-web -- tt-6586-record-save.web.spec.ts`
 */
import { expect, test, type Page } from '@playwright/test';
import {
  createPersonalProjectWithPassage,
  ensureSpeaker,
  listPassageMedia,
  liveMedia,
  loginWeb,
  openRecordStep,
  passageIdFromUrl,
  recordAndPause,
  recordSave,
  versionDialogLabels,
} from './webHelpers';

const stamp = Date.now().toString(36);

async function openFreshRecord(
  page: Page,
  projectName: string
): Promise<string> {
  await createPersonalProjectWithPassage(page, projectName);
  await openRecordStep(page);
  await ensureSpeaker(page, 'TT-6586 Speaker');
  return passageIdFromUrl(page);
}

async function expectOneSave(page: Page): Promise<void> {
  await expect(recordSave(page)).toHaveCount(1);
}

async function expectSettledVersions(
  page: Page,
  passageId: string,
  beforeCount: number
): Promise<void> {
  await expect
    .poll(
      async () => liveMedia(await listPassageMedia(page, passageId)).length,
      {
        timeout: 30_000,
      }
    )
    .toBe(beforeCount + 1);
  const live = liveMedia(await listPassageMedia(page, passageId));
  const names = live.map((r) => r.originalFile);
  expect(
    new Set(names).size,
    `duplicate originalFile: ${names.join(', ')}`
  ).toBe(names.length);
  const versions = live.map((r) => r.version);
  expect(new Set(versions).size).toBe(versions.length);
  expect(live.some((r) => r.originalFile.includes('_autosave'))).toBe(false);

  const labels = await versionDialogLabels(page);
  if (labels.length > 0) {
    expect(new Set(labels).size, `Versions dialog: ${labels.join(', ')}`).toBe(
      labels.length
    );
  }
}

test.describe('TT-6586 Record Save', () => {
  test('a finished Save keeps one version after going offline and back', async ({
    page,
  }) => {
    await loginWeb(page);
    const passageId = await openFreshRecord(page, `TT-6586 after ${stamp}`);
    const before = liveMedia(await listPassageMedia(page, passageId)).length;

    await recordAndPause(page);
    await expectOneSave(page);
    await recordSave(page).click();
    await expect(recordSave(page)).toBeDisabled({ timeout: 30_000 });

    await page.context().setOffline(true);
    await page.waitForTimeout(5000);
    await page.context().setOffline(false);
    await page.waitForTimeout(5000);

    await expectOneSave(page);
    await expect(recordSave(page)).toBeDisabled();
    await expectSettledVersions(page, passageId, before);
  });

  test('retrying a Save that failed offline does not add a second version', async ({
    page,
  }) => {
    await loginWeb(page);
    const passageId = await openFreshRecord(page, `TT-6586 offline ${stamp}`);
    const before = liveMedia(await listPassageMedia(page, passageId)).length;

    await recordAndPause(page);
    await expectOneSave(page);
    // Drop the connection once the Save upload is in flight. A fixed +300 ms
    // wait often lets a warm Save finish before the disconnect.
    const uploadStarted = page.waitForRequest(
      (r) =>
        (r.method() === 'PUT' && /amazonaws\.com/.test(r.url())) ||
        (r.method() === 'PATCH' && /\/api\/mediafiles\//.test(r.url())),
      { timeout: 30_000 }
    );
    await recordSave(page).click();
    await uploadStarted;
    await page.context().setOffline(true);
    await page.waitForTimeout(8000);
    await page.context().setOffline(false);
    await page.waitForTimeout(6000);

    await expectOneSave(page);
    if (await recordSave(page).isEnabled()) {
      await recordSave(page).click();
    }
    await expect(recordSave(page)).toBeDisabled({ timeout: 30_000 });
    // Autosave is 3 s; wait past a late autosave after the retry.
    await page.waitForTimeout(8000);
    await expectSettledVersions(page, passageId, before);
  });
});
