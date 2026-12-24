/**
 * TT-7909: deletes every team whose name starts with "TT-7909 " (left behind
 * when a measurement run is killed before its afterAll). Run on its own:
 * `npm run test:perf -- cleanup`.
 */
import { expect, test } from '@playwright/test';
import { WEB_URL, credentials, teamCard, waitQueueEmpty } from './syncHarness';

test('delete leftover TT-7909 teams', async ({ page }) => {
  test.setTimeout(900_000);
  page.on('dialog', (d) => d.dismiss().catch(() => {}));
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
  await page.waitForTimeout(5000);
  for (let i = 0; i < 50; i++) {
    const cards = page.locator('#TeamItem').filter({ hasText: /TT-7909 / });
    if ((await cards.count()) === 0) break;
    const name = (await cards.first().innerText()).split('\n')[0];
    console.log(`deleting ${name}`);
    await cards.first().locator('#teamSettings').click();
    await page.locator('#teamDialog').waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Advanced' }).click();
    await page.locator('#deleteExpand').click();
    await page.locator('#alertYes').click();
    await waitQueueEmpty(page, 180_000);
    await teamCard(page, name ?? '')
      .waitFor({ state: 'hidden', timeout: 60_000 })
      .catch(() => {});
  }
});
