import { expect, type Page } from '@playwright/test';
import path from 'path';
import dotenv from 'dotenv';
import { waitForOrbitQueueEmpty } from './helpers';

dotenv.config({ path: path.join(__dirname, '../../web/.env.local') });
dotenv.config({
  path: path.join(__dirname, '../../web/.env.development.local'),
  override: true,
});

export const credentials = {
  username: process.env.VITE_TEST_EMAIL1 ?? '',
  password: process.env.VITE_TEST_PW1 ?? '',
};
export const API_HOST = (process.env.VITE_HOST ?? '').replace(/\/$/, '');
export const WEB_URL = (
  process.env.E2E_WEB_URL ?? 'http://localhost:3000'
).replace(/\/$/, '');

export interface PassageMedia {
  id: string;
  version: number;
  originalFile: string;
  archived: boolean;
}

export async function loginWeb(page: Page): Promise<Page> {
  page.on('dialog', (d) => d.dismiss().catch(() => {}));
  await page.goto(`${WEB_URL}/`, { waitUntil: 'commit' });
  const team = page.getByText('Personal Audio Projects');
  const auth0 = page.locator('input[name="email"], input[name="username"]');
  await expect
    .poll(
      async () =>
        (await team.isVisible().catch(() => false)) ||
        page.url().includes('auth0.com') ||
        (await auth0.count()) > 0,
      { timeout: 60_000 }
    )
    .toBe(true);
  if (await team.isVisible().catch(() => false)) return page;
  if (!page.url().includes('auth0.com')) {
    const login = page.getByRole('button', { name: /log ?in|sign ?in/i });
    if (await login.count()) await login.first().click();
    await expect
      .poll(() => page.url(), { timeout: 60_000 })
      .toMatch(/auth0\.com/);
  }
  const email = page
    .locator('input[name="email"], input[name="username"]')
    .first();
  await email.waitFor({ state: 'visible', timeout: 30_000 });
  await email.fill(credentials.username);
  const password = page.locator('input[name="password"]');
  if (!(await password.isVisible().catch(() => false))) {
    await page.locator('button[type="submit"]').first().click();
  }
  await password.fill(credentials.password);
  await page.locator('button[type="submit"]').last().click();
  await page.waitForURL((u) => u.href.startsWith(WEB_URL), { timeout: 60_000 });
  await page.getByText('Personal Audio Projects').waitFor({ timeout: 120_000 });
  return page;
}

async function pickLanguage(page: Page): Promise<void> {
  const langField = page.locator('#lang-bcp47');
  await langField.waitFor({ state: 'visible' });
  const shown = ((await langField.inputValue().catch(() => '')) || '').trim();
  if (/^English\b/i.test(shown)) return;

  await langField.click();
  const languagePicker = page.locator('#LanguagePicker');
  await languagePicker.waitFor({ state: 'visible' });
  // A filled language keeps the result list hidden until the search field is
  // clicked (`handleLanguageClick` clears the selected tag). `fill` alone
  // does not fire that click.
  const search = languagePicker.locator('#language');
  await search.click();
  await search.fill('English');
  const english = languagePicker
    .getByRole('button', { name: /^English/ })
    .first();
  await english.waitFor({ state: 'visible', timeout: 15_000 });
  await english.click();
  await languagePicker.getByRole('button', { name: 'Save' }).click();
  await languagePicker.waitFor({ state: 'hidden' });
}

/** Personal scripture project with one Genesis 1:1 passage. */
export async function createPersonalProjectWithPassage(
  page: Page,
  projectName: string
): Promise<void> {
  await page.locator('#PersonalItem [id^="teamAdd-"]').click();
  await page.locator('#projectSettings').waitFor({ state: 'visible' });
  await page.locator('#project-name').fill(projectName);
  await page.getByRole('radio', { name: 'Scripture' }).click();
  await page.locator('#project-book').click();
  await page.keyboard.type('Genesis');
  await page
    .getByRole('option', { name: /Genesis/ })
    .first()
    .click();
  await pickLanguage(page);
  await page.locator('#primaryAction').click();
  await page
    .locator('#planSheetAddSec')
    .waitFor({ state: 'visible', timeout: 30_000 });

  if ((await page.locator('td.book.pass').count()) === 0) {
    await page.locator('#planSheetAddSec').click();
    await page.locator('#secEnd').click();
  }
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

export async function openRecordStep(page: Page): Promise<void> {
  const passageRow = page
    .locator('table.data-grid tr')
    .filter({ has: page.locator('td.book.pass') })
    .first();
  await passageRow.locator('[class*="MuiBadge"]').first().click();
  await page.waitForURL(/\/detail\//, { timeout: 30_000 });
  for (let i = 0; i < 5; i++) {
    if (await page.locator('[aria-label="record"]:visible').count()) break;
    await page
      .getByText(/^Record$/)
      .first()
      .click();
    const cont = page.getByRole('button', { name: 'Continue' });
    if (await cont.count()) await cont.click();
    await page.waitForTimeout(1000);
  }
  await page.locator('[aria-label="record"]').waitFor({
    state: 'visible',
    timeout: 30_000,
  });
}

export async function ensureSpeaker(page: Page, name: string): Promise<void> {
  const select = page.getByText('Select Speaker...');
  if (!(await select.count())) return;
  await select.click();
  await page.locator('#speaker-name').fill(name);
  await page.waitForTimeout(500);
  const option = page.locator('#speaker-name-option-0');
  if (await option.count()) await option.click();
  else await page.keyboard.press('Enter');
  if (await page.locator('#spkr-later').count()) {
    await page.locator('#spkr-later').click();
  }
}

export async function recordAndPause(page: Page): Promise<void> {
  const rec = page.locator('[aria-label="record"]:visible').first();
  await rec.click();
  await page.waitForTimeout(3500);
  if (await rec.count()) await rec.click();
  else await page.keyboard.press('F9');
  await expect(recordSave(page)).toBeEnabled({ timeout: 15_000 });
}

export function recordSave(page: Page) {
  return page.locator('button:visible', { hasText: /^Save$/ });
}

export function passageIdFromUrl(page: Page): string {
  const match = /\/detail\/[^/]+\/([^/?#]+)/.exec(page.url());
  if (!match) throw new Error(`not on passage detail: ${page.url()}`);
  return match[1];
}

/**
 * GET `${VITE_HOST}${path}` from the page with the signed-in user's token.
 * Reads the server's view, independent of what the app holds in memory.
 */
export async function apiGetJson<T = unknown>(
  page: Page,
  path: string
): Promise<T> {
  expect(API_HOST, 'VITE_HOST must be set').not.toBe('');
  return page.evaluate(
    async ({ apiHost, path: p }) => {
      const key = Object.keys(localStorage).find((k) => k.includes('auth0'));
      let token = '';
      if (key) {
        try {
          const parsed = JSON.parse(localStorage.getItem(key) ?? '{}') as {
            body?: { access_token?: string };
            access_token?: string;
          };
          token = parsed.body?.access_token ?? parsed.access_token ?? '';
        } catch {
          token = '';
        }
      }
      if (!token) {
        const apiKey = Object.keys(localStorage).find((k) =>
          /transcriber_api|access_token/i.test(k)
        );
        if (apiKey) {
          try {
            const parsed = JSON.parse(localStorage.getItem(apiKey) ?? '{}') as {
              body?: { access_token?: string };
            };
            token = parsed.body?.access_token ?? '';
          } catch {
            token = '';
          }
        }
      }
      const res = await fetch(`${apiHost}${p}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`GET ${p}: ${res.status}`);
      return res.json();
    },
    { apiHost: API_HOST, path }
  ) as Promise<T>;
}

/** The server id Orbit's key map holds for a local record id, or ''. */
export async function remoteIdOf(
  page: Page,
  type: string,
  id: string
): Promise<string> {
  if (/^\d+$/.test(id)) return id;
  return page.evaluate(
    async ({ type: t, id: i }) => {
      const schemaUrl = '/src/schema.tsx';
      const { coordinator } = (await import(schemaUrl)) as {
        coordinator: {
          getSource: (name: string) => {
            keyMap: {
              idToKey: (
                type: string,
                key: string,
                id: string
              ) => string | undefined;
            };
          };
        };
      };
      return (
        coordinator.getSource('memory').keyMap.idToKey(t, 'remoteId', i) ?? ''
      );
    },
    { type, id }
  );
}

export async function listPassageMedia(
  page: Page,
  passageId: string
): Promise<PassageMedia[]> {
  expect(API_HOST, 'VITE_HOST must be set').not.toBe('');
  return page.evaluate(
    async ({ apiHost, passageId: id }) => {
      const key = Object.keys(localStorage).find((k) => k.includes('auth0'));
      let token = '';
      if (key) {
        const raw = localStorage.getItem(key);
        try {
          const parsed = JSON.parse(raw ?? '{}') as {
            body?: { access_token?: string };
            access_token?: string;
          };
          token = parsed.body?.access_token ?? parsed.access_token ?? '';
        } catch {
          token = '';
        }
      }
      if (!token) {
        const apiKey = Object.keys(localStorage).find((k) =>
          /transcriber_api|access_token/i.test(k)
        );
        if (apiKey) {
          try {
            const parsed = JSON.parse(localStorage.getItem(apiKey) ?? '{}') as {
              body?: { access_token?: string };
            };
            token = parsed.body?.access_token ?? '';
          } catch {
            token = '';
          }
        }
      }
      // Detail URLs carry the Orbit passage id. The API filter wants the
      // remote integer (`filter[passage-id]` rejects a UUID with 400).
      let remotePassageId = id;
      if (!/^\d+$/.test(id)) {
        const schemaUrl = '/src/schema.tsx';
        const { coordinator } = (await import(schemaUrl)) as {
          coordinator: {
            getSource: (name: string) => {
              keyMap: {
                idToKey: (
                  type: string,
                  key: string,
                  id: string
                ) => string | undefined;
              };
            };
          };
        };
        remotePassageId =
          coordinator
            .getSource('memory')
            .keyMap.idToKey('passage', 'remoteId', id) ?? '';
        if (!remotePassageId) {
          throw new Error(`no remote passage id for ${id}`);
        }
      }
      const res = await fetch(
        `${apiHost}/api/mediafiles?filter[passage-id]=${remotePassageId}&page[size]=100`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!res.ok) {
        throw new Error(`mediafiles list ${res.status} for ${remotePassageId}`);
      }
      const json = (await res.json()) as {
        data?: Array<{
          id: string;
          attributes?: {
            'passage-id'?: number | string;
            'version-number'?: number;
            'original-file'?: string;
            archived?: boolean;
          };
          relationships?: { passage?: { data?: { id?: string } } };
        }>;
      };
      return (json.data ?? [])
        .filter((d) => {
          const passage =
            d.attributes?.['passage-id'] ??
            d.relationships?.passage?.data?.id ??
            '';
          return String(passage) === String(remotePassageId);
        })
        .map((d) => ({
          id: d.id,
          version: d.attributes?.['version-number'] ?? 0,
          originalFile: d.attributes?.['original-file'] ?? '',
          archived: Boolean(d.attributes?.archived),
        }));
    },
    { apiHost: API_HOST, passageId }
  );
}

export function liveMedia(rows: PassageMedia[]): PassageMedia[] {
  return rows.filter((r) => !r.archived);
}

export async function versionDialogLabels(page: Page): Promise<string[]> {
  const versions = page.locator('#pdRecordVersions');
  if (!(await versions.count())) return [];
  await versions.click();
  const dialog = page.locator('[role=dialog]').last();
  await dialog.waitFor({ state: 'visible', timeout: 15_000 });
  const text = await dialog.innerText();
  await page.keyboard.press('Escape');
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /\.(ogg|wav|webm|mp3)$/i.test(line));
}
