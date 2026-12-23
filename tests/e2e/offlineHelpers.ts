import { expect, test, type Page, type Route } from '@playwright/test';
import { API_HOST, loginWeb } from './webHelpers';
import { seedBacklog } from '../perf/inPage';

/** Tracks the requests the page sends that match `match`. */
export function countRequests(
  page: Page,
  match: (method: string, url: string) => boolean
): { readonly count: number; readonly urls: string[] } {
  const urls: string[] = [];
  page.on('request', (r) => {
    if (match(r.method(), r.url())) urls.push(`${r.method()} ${r.url()}`);
  });
  return {
    get count() {
      return urls.length;
    },
    urls,
  };
}

const isApi = (url: string, path: string) =>
  url.startsWith(`${API_HOST}${path}`);

/**
 * The first matching request reaches the server and is applied there, but
 * the page sees a reset connection instead of the answer: a link that drops
 * while the response is on its way back. `answer` resolves with what the
 * server answered.
 */
export async function loseResponseOnce(
  page: Page,
  match: (method: string, url: string, body: string) => boolean
): Promise<{ answer: Promise<{ status: number; body: string }> }> {
  let fired = false;
  let resolveAnswer: (a: { status: number; body: string }) => void = () => {};
  const answer = new Promise<{ status: number; body: string }>(
    (r) => (resolveAnswer = r)
  );
  await page.route(
    () => true,
    async (route: Route) => {
      const req = route.request();
      if (fired || !match(req.method(), req.url(), req.postData() ?? ''))
        return route.fallback();
      fired = true;
      const res = await route.fetch();
      const body = await res.text().catch(() => '');
      resolveAnswer({ status: res.status(), body });
      await route.abort('connectionreset');
    }
  );
  // Wrapped: an async function returning a promise would wait for it.
  return { answer };
}

/** `data.id` of a JSON:API answer body, or ''. */
export const jsonApiId = (body: string): string => {
  try {
    const id = (JSON.parse(body) as { data?: { id?: string | number } }).data
      ?.id;
    return id === undefined ? '' : String(id);
  } catch {
    return '';
  }
};

/** A POST to `path` whose body contains `bodyHas` (to pick one write out of
 * the traffic, e.g. by a title the test typed). */
export const apiPost =
  (path: string, bodyHas = '') =>
  (method: string, url: string, body = '') =>
    method === 'POST' && isApi(url, path) && body.includes(bodyHas);

/** Clicks a workflow step in the passage detail step bar until it is the
 * current step (the step bar is SVG; a click before it is ready is lost). */
export async function openStep(page: Page, name: string): Promise<void> {
  const current = page.locator('p', { hasText: new RegExp(`^${name}$`) });
  for (let i = 0; i < 10; i++) {
    if (await current.count()) return;
    await page
      .locator('svg text, svg tspan, [cursor=pointer]')
      .getByText(name, { exact: true })
      .first()
      .click({ force: true })
      .catch(() => {});
    const cont = page.getByRole('button', { name: 'Continue' });
    if (await cont.count()) await cont.click().catch(() => {});
    await page.waitForTimeout(1500);
  }
  await expect(current.first()).toBeVisible({ timeout: 10_000 });
}

/** Local id → server id for every record of `type` in Orbit memory whose
 * attribute `attr` equals `value`. */
export async function memoryRecords(
  page: Page,
  type: string
): Promise<
  Array<{ id: string; remoteId: string; attributes: Record<string, unknown> }>
> {
  return page.evaluate(async (t) => {
    const schemaUrl = '/src/schema.tsx';
    const { coordinator } = (await import(schemaUrl)) as {
      coordinator: {
        getSource: (name: string) => {
          cache: {
            getRecordsSync: (
              type: string
            ) => Array<{ id: string; attributes?: Record<string, unknown> }>;
          };
          keyMap: {
            idToKey: (type: string, key: string, id: string) => string;
          };
        };
      };
    };
    const memory = coordinator.getSource('memory');
    return memory.cache.getRecordsSync(t).map((r) => ({
      id: r.id,
      remoteId: memory.keyMap.idToKey(t, 'remoteId', r.id) ?? '',
      attributes: r.attributes ?? {},
    }));
  }, type);
}

/** Waits until every record of these types in memory has a server id: the
 * sheet's own save has reached the server (the queue can read empty for a
 * moment before a save's task is queued). */
export async function waitForServerIds(
  page: Page,
  types: string[] = ['section', 'passage'],
  timeoutMs = 60_000
): Promise<void> {
  await expect
    .poll(
      async () => {
        let missing = 0;
        for (const t of types)
          missing += (await memoryRecords(page, t)).filter(
            (r) => !r.remoteId
          ).length;
        return missing;
      },
      { timeout: timeoutMs, intervals: [500] }
    )
    .toBe(0);
  await page.waitForTimeout(1000);
}

/** Rejects after `ms` with `what`, so a wait that can't finish fails the
 * test with a reason instead of running into the test timeout. */
export const within = <T>(work: Promise<T>, ms: number, what: string) =>
  Promise.race([
    work,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`${what}: not within ${ms} ms`)), ms)
    ),
  ]);

/** Adds a section (with its passage) at the end of the sheet, as a user
 * does: Add Section → At end, type the title and the passage reference. */
export async function addSectionAtEnd(
  page: Page,
  title: string,
  reference = '1:2'
): Promise<void> {
  const titles = page.locator('td.set.title-spell');
  const before = await titles.count();
  await page.locator('#planSheetAddSec').click();
  await page.locator('#secEnd').click();
  await expect(titles).toHaveCount(before + 1, { timeout: 10_000 });
  await titles.last().dblclick();
  await page.waitForTimeout(300);
  await page.keyboard.type(title);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  const ref = page.locator('td.pass.refErr, td.pass.ref').last();
  await ref.dblclick();
  await page.waitForTimeout(300);
  await page.keyboard.type(reference);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
}

/** How many times each of `titles` shows on the sheet for another browser
 * (a teammate, a second device) opening the project fresh. */
export async function titlesSeenFresh(
  page: Page,
  projectName: string,
  titles: string[]
): Promise<number[]> {
  const context = await page
    .context()
    .browser()!
    .newContext({ viewport: { width: 1600, height: 1000 } });
  try {
    const fresh = await loginWeb(await context.newPage());
    await fresh.getByText(projectName, { exact: true }).first().click();
    await fresh
      .locator('#planSheetAddSec')
      .waitFor({ state: 'visible', timeout: 60_000 });
    await fresh
      .getByText(titles[titles.length - 1], { exact: true })
      .first()
      .waitFor({ state: 'visible', timeout: 30_000 })
      .catch(() => {});
    await fresh.waitForTimeout(3000);
    await fresh.screenshot({
      path: test.info().outputPath('fresh-browser.png'),
      fullPage: true,
    });
    const counts: number[] = [];
    for (const t of titles)
      counts.push(await fresh.getByText(t, { exact: true }).count());
    return counts;
  } finally {
    await context.close();
  }
}

/** Cuts the browser's connection and waits until the app has noticed. */
export async function goOffline(page: Page): Promise<void> {
  await page.context().setOffline(true);
  await page.waitForFunction(() => !navigator.onLine);
}

export async function goOnline(page: Page): Promise<void> {
  await page.context().setOffline(false);
  await page.waitForFunction(() => navigator.onLine);
}

/** The catch-up run's status (idle, exporting, uploading, applying, sent,
 * cancelled, failed), from the app's own module. */
export async function itfStatus(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const url = '/src/utils/itfReconnectRun.ts';
    const m = (await import(/* @vite-ignore */ url)) as {
      getItfReconnectStatus: () => string;
    };
    return m.getItfReconnectStatus();
  });
}

/** Records every catch-up status change from now on; read with `itfPhases`. */
export async function recordItfPhases(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const url = '/src/utils/itfReconnectRun.ts';
    const m = (await import(/* @vite-ignore */ url)) as {
      getItfReconnectStatus: () => string;
      subscribeItfReconnect: (cb: () => void) => () => void;
    };
    const w = window as unknown as { __itfPhases?: string[] };
    const phases: string[] = [];
    w.__itfPhases = phases;
    m.subscribeItfReconnect(() => {
      const s = m.getItfReconnectStatus();
      if (phases[phases.length - 1] !== s) phases.push(s);
    });
  });
}

export const itfPhases = (page: Page): Promise<string[]> =>
  page.evaluate(
    () => (window as unknown as { __itfPhases?: string[] }).__itfPhases ?? []
  );

export interface LocalMediaBlob {
  key: string;
  projectId: string;
  status: 'uploadPending' | 'cloudBacked';
  size: number;
  mediafileId?: string;
}

/** Every Local Media Blob on this device (IndexedDB `localMedia`). */
export async function listLocalMediaBlobs(
  page: Page
): Promise<LocalMediaBlob[]> {
  return page.evaluate(
    () =>
      new Promise<LocalMediaBlob[]>((resolve, reject) => {
        const open = indexedDB.open('localMedia');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains('blobs')) {
            db.close();
            resolve([]);
            return;
          }
          const all = db.transaction('blobs').objectStore('blobs').getAll();
          all.onsuccess = () => {
            db.close();
            resolve(
              (all.result as LocalMediaBlob[]).map((r) => ({
                key: r.key,
                projectId: r.projectId,
                status: r.status,
                size: r.size,
                mediafileId: r.mediafileId,
              }))
            );
          };
          all.onerror = () => reject(all.error);
        };
      })
  );
}

/** Local Orbit id of the project named `name`. */
export async function projectIdOf(page: Page, name: string): Promise<string> {
  const p = (await memoryRecords(page, 'project')).find(
    (r) => r.attributes.name === name
  );
  if (!p) throw new Error(`project ${name} not in memory`);
  return p.id;
}

/** The APM logo / Home button, back to the team screen, as a user does. */
export async function goHomeScreen(page: Page): Promise<void> {
  const personal = page.getByText('Personal Audio Projects');
  for (let i = 0; i < 3 && !(await personal.isVisible()); i++) {
    const home = page.getByRole('button', { name: 'Home' }).first();
    const back = page.getByRole('button', { name: 'back' }).first();
    if (await home.isVisible().catch(() => false)) await home.click();
    else if (await back.isVisible().catch(() => false)) await back.click();
    await personal.waitFor({ timeout: 10_000 }).catch(() => {});
  }
  await personal.waitFor({ timeout: 30_000 });
}

/** Clicks a project's card on the team screen (TeamContext.loadProject: the
 * leave gate, then the project opens). */
export async function clickProjectCard(
  page: Page,
  name: string
): Promise<void> {
  await page.getByText(name, { exact: true }).first().click();
}

/** Passage detail Record step of the sheet's first passage, ready to record. */
export async function openRecord(page: Page): Promise<void> {
  const passageRow = page
    .locator('table.data-grid tr')
    .filter({ has: page.locator('td.book.pass') })
    .first();
  await passageRow.locator('[class*="MuiBadge"]').first().click();
  await page.waitForURL(/\/detail\//, { timeout: 30_000 });
  await openStep(page, 'Record');
  await page
    .locator('[aria-label="record"]')
    .waitFor({ state: 'visible', timeout: 30_000 });
}

/** Holds every request `match` picks until `release()` is called: a link
 * that stalls mid-upload. */
export async function holdRequests(
  page: Page,
  match: (method: string, url: string) => boolean
): Promise<{ held: () => number; release: () => Promise<void> }> {
  const waiting: Route[] = [];
  let releasing = false;
  await page.route(
    () => true,
    async (route) => {
      const r = route.request();
      if (releasing || !match(r.method(), r.url())) return route.fallback();
      waiting.push(route);
    }
  );
  return {
    held: () => waiting.length,
    release: async () => {
      releasing = true;
      for (const route of waiting.splice(0))
        await route.fallback().catch(() => {});
    },
  };
}

/** A WAV of `seconds` of 16 kHz mono noise (noise: the ITF zip can't shrink
 * it, as it can't shrink real compressed takes). */
export function noiseWavBase64(seconds: number): string {
  const rate = 16_000;
  const data = Buffer.alloc(rate * 2 * seconds);
  for (let i = 0; i < data.length; i++)
    data[i] = Math.floor(Math.random() * 256);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]).toString('base64');
}

/**
 * Saves `takes` recordings while offline through the app's own nextUpload,
 * the call the Record step's Save makes (each becomes an Upload Pending blob
 * plus a local-only mediafile), then waits until the app knows it is
 * offline. Stands in for recording that many takes with the microphone.
 */
export async function seedOfflineTakes(
  page: Page,
  projectName: string,
  takes: number,
  secondsPerTake: number
): Promise<{ files: string[]; queueLength: number }> {
  await goOffline(page);
  const result = await page.evaluate(seedBacklog, {
    projectName,
    takes,
    editsPerTake: 0,
    tag: projectName.replace(/\s+/g, '_'),
    wavBase64: noiseWavBase64(secondsPerTake),
    mode: 'web' as const,
  });
  await page.waitForFunction(
    () => localStorage.getItem('connected') === 'false',
    null,
    { timeout: 60_000 }
  );
  return { files: result.files, queueLength: result.queueLength };
}

/** S3 part PUTs of a multipart upload (presigned URLs carry partNumber). */
export const isPartPut = (method: string, url: string) =>
  method === 'PUT' && /[?&]partNumber=\d+/.test(url) && /uploadId=/.test(url);

export const partOf = (url: string) => ({
  partNumber: Number(/[?&]partNumber=(\d+)/.exec(url)?.[1] ?? 0),
  uploadId: decodeURIComponent(/[?&]uploadId=([^&]+)/.exec(url)?.[1] ?? ''),
});

/** Saved multipart progress rows (IndexedDB `itfUpload`). */
export async function savedUploadProgress(
  page: Page
): Promise<Array<{ key: string; uploadId: string; parts: number }>> {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        const open = indexedDB.open('itfUpload');
        open.onerror = () => resolve([]);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains('uploads')) {
            db.close();
            resolve([]);
            return;
          }
          const all = db.transaction('uploads').objectStore('uploads').getAll();
          all.onsuccess = () => {
            db.close();
            resolve(
              (
                all.result as Array<{
                  key: string;
                  uploadId: string;
                  parts: unknown[];
                }>
              ).map((r) => ({
                key: r.key,
                uploadId: r.uploadId,
                parts: r.parts.length,
              }))
            );
          };
          all.onerror = () => resolve([]);
        };
      })
  );
}
