/**
 * TT-7909 measurement harness: node-side helpers shared by the web and
 * desktop specs (login, project setup, network conditions, timing, results).
 * See docs/compare-itf-indexedDbSync.md, "Measured: per-item vs ITF".
 */
import {
  expect,
  type BrowserContext,
  type CDPSession,
  type Page,
} from '@playwright/test';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import dotenv from 'dotenv';
import {
  addSections,
  checkServer,
  localState,
  type LocalState,
  type SeedResult,
  type ServerCheck,
} from './inPage';

// Mirror Vite's env loading order, same as tests/e2e.
dotenv.config({
  path: path.join(__dirname, '../../web/.env.local'),
  quiet: true,
});
dotenv.config({
  path: path.join(__dirname, '../../web/.env.development.local'),
  override: true,
  quiet: true,
});

export const credentials = {
  username: process.env.VITE_TEST_EMAIL1 ?? '',
  password: process.env.VITE_TEST_PW1 ?? '',
};
export const API_HOST = (process.env.VITE_HOST ?? '').replace(/\/$/, '');
/** The web dev server (`cd web; npx vite --port 5183`). Desktop loads it too. */
export const WEB_URL = (
  process.env.PERF_WEB_URL ?? 'http://localhost:5183'
).replace(/\/$/, '');

/** Backlog sizes to run, e.g. PERF_SIZES=5,50 (default) or 5,50,500. */
export const SIZES = (process.env.PERF_SIZES ?? '5,50')
  .split(',')
  .map((s) => Number(s.trim()))
  .filter((n) => n > 0);
/** Conditions to run, e.g. PERF_CONDITIONS=normal,highRtt,drop (default). */
export const CONDITIONS = (process.env.PERF_CONDITIONS ?? 'normal,highRtt,drop')
  .split(',')
  .map((s) => s.trim()) as Condition[];
export const RUNS = Number(process.env.PERF_RUNS ?? '1');
/** Give up on one measurement after this many minutes (recorded as not confirmed). */
export const TIMEOUT_MIN = Number(process.env.PERF_TIMEOUT_MIN ?? '30');
/** Queued edits per take (passage title / section name, alternating). */
export const EDITS_PER_TAKE = Number(process.env.PERF_EDITS_PER_TAKE ?? '2');
/** Sections (one passage each) the takes and edits are spread over. */
export const SECTIONS = 10;

export type Condition = 'normal' | 'highRtt' | 'drop';
export type SyncPath = 'perItem' | 'itf';

/**
 * High-RTT profile: 300 ms added latency per request, 1.6 Mbps down and
 * 750 kbps up (between DevTools' "Fast 3G" and "Slow 4G"). Applied with CDP
 * Network.emulateNetworkConditions to the app page only.
 */
export const HIGH_RTT = {
  latency: 300,
  downloadThroughput: (1.6 * 1024 * 1024) / 8,
  uploadThroughput: (750 * 1024) / 8,
};
/** Dropped connection: offline for this long, once, partway through the sync. */
export const DROP_MS = 15_000;

// ---------------------------------------------------------------------------
// Synthetic audio

/**
 * A 1 s, 16 kHz, 16-bit mono PCM WAV of white noise: 32,044 bytes. Small
 * so a 500-take backlog stays feasible. Noise, not a tone, so the ITF zip
 * cannot shrink it (real takes are compressed audio, which zip can't shrink
 * either); the audio then crosses the link at full size on both paths.
 * seedBacklog refills the samples with fresh noise for every take.
 */
export function syntheticWav(): Buffer {
  const rate = 16_000;
  const samples = rate;
  // Random samples: white noise, which deflate cannot shrink.
  const data = crypto.randomBytes(samples * 2);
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
  return Buffer.concat([h, data]);
}

// ---------------------------------------------------------------------------
// Bearer token: read off the app's own API requests

export class TokenWatcher {
  token = '';
  constructor(page: Page) {
    page.on('request', (r) => {
      if (!r.url().startsWith(API_HOST)) return;
      const auth = r.headers()['authorization'];
      if (auth?.startsWith('Bearer ') && auth.length > 20)
        this.token = auth.slice(7);
    });
  }
  async get(): Promise<string> {
    await expect.poll(() => this.token, { timeout: 60_000 }).not.toBe('');
    return this.token;
  }
}

/** Counts API requests by "METHOD /api/table" while a sync runs. */
export class RequestLog {
  counts = new Map<string, number>();
  failed = 0;
  /** First request that sends offline work (POST/PATCH/PUT), ms since start(). */
  firstSendMs: number | undefined;
  /** Last successful PATCH (a replayed edit) finished, ms since start(). */
  lastPatchMs: number | undefined;
  /** HTTP errors and ITF console errors seen while on. */
  errors: string[] = [];
  private startedAt = 0;
  private on = false;
  constructor(page: Page) {
    page.on('request', (r) => {
      if (!this.on || r.url().includes('tt7909check')) return;
      const u = new URL(r.url());
      const key = r.url().startsWith(API_HOST)
        ? `${r.method()} ${u.pathname.split('/').slice(0, 3).join('/')}`
        : `${r.method()} ${u.host.includes('amazonaws') ? 's3' : u.host}`;
      this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
      if (
        this.firstSendMs === undefined &&
        r.method() !== 'GET' &&
        r.url().startsWith(API_HOST)
      )
        this.firstSendMs = Date.now() - this.startedAt;
    });
    page.on('requestfailed', () => {
      if (this.on) this.failed += 1;
    });
    page.on('response', (res) => {
      if (!this.on || res.status() < 400) return;
      const u = new URL(res.url());
      if (this.errors.length < 20)
        this.errors.push(
          `${res.request().method()} ${u.host.includes('amazonaws') ? 's3' : ''}${u.pathname.slice(0, 60)} -> ${res.status()}`
        );
    });
    page.on('console', (m) => {
      if (
        this.on &&
        m.type() === 'error' &&
        /ITF|multipart|upload/i.test(m.text()) &&
        this.errors.length < 20
      )
        this.errors.push(`console: ${m.text().slice(0, 200)}`);
    });
    page.on('requestfinished', (r) => {
      if (this.on && r.method() === 'PATCH' && r.url().startsWith(API_HOST))
        this.lastPatchMs = Date.now() - this.startedAt;
    });
  }
  start() {
    this.counts.clear();
    this.failed = 0;
    this.firstSendMs = undefined;
    this.lastPatchMs = undefined;
    this.errors = [];
    this.startedAt = Date.now();
    this.on = true;
  }
  snapshot() {
    return Object.fromEntries(this.counts);
  }
  stop() {
    this.on = false;
    return {
      ...Object.fromEntries(this.counts),
      failed: this.failed,
      firstSendMs: this.firstSendMs ?? -1,
      lastPatchMs: this.lastPatchMs ?? -1,
    };
  }
}

// ---------------------------------------------------------------------------
// Forcing a path regardless of N (test-only)

export type ForcedPath = 'perItem' | 'itf';

/**
 * Makes the app's own catch-up decision (`isCatchUpBacklog` in
 * web/src/utils/catchUpThreshold.ts) answer as the harness says, so both
 * paths can be timed at every backlog size. Nothing in web/src changes: the
 * dev server's copy of that one module is rewritten on the way to the page,
 * and `globalThis.__tt7909ForcePath` ('perItem' | 'itf') then decides; unset,
 * the app's threshold applies. Install before the app loads.
 */
export async function installPathOverride(
  context: BrowserContext
): Promise<void> {
  await context.route(
    (url) => url.pathname.endsWith('/src/utils/catchUpThreshold.ts'),
    async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      const patched = body.replace(
        /backlog\s*>=\s*(\(e2eThreshold\s*\?\?\s*CATCH_UP_THRESHOLD\)|CATCH_UP_THRESHOLD)/,
        "(globalThis.__tt7909ForcePath === 'itf' ? true : globalThis.__tt7909ForcePath === 'perItem' ? false : $&)"
      );
      if (patched === body)
        throw new Error(
          'TT-7909: catchUpThreshold.ts changed; update installPathOverride'
        );
      await route.fulfill({ response, body: patched });
    }
  );
}

export async function forcePath(page: Page, path: ForcedPath): Promise<void> {
  await page.evaluate((p) => {
    (globalThis as { __tt7909ForcePath?: string }).__tt7909ForcePath = p;
  }, path);
  // Check the override reached the app's module.
  const ok = await page.evaluate(async (p) => {
    const m = await import(
      /* @vite-ignore */ '/src/utils/catchUpThreshold.ts' as string
    );
    return (
      m.isCatchUpBacklog(0) === (p === 'itf') &&
      m.isCatchUpBacklog(100000) === (p === 'itf')
    );
  }, path);
  if (!ok) throw new Error('TT-7909: path override is not in effect');
}

// ---------------------------------------------------------------------------
// Network conditions (CDP on the app page)

export async function setNetwork(
  cdp: CDPSession,
  state: { offline: boolean; throttled: boolean }
): Promise<void> {
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: state.offline,
    latency: state.throttled ? HIGH_RTT.latency : 0,
    downloadThroughput: state.throttled ? HIGH_RTT.downloadThroughput : -1,
    uploadThroughput: state.throttled ? HIGH_RTT.uploadThroughput : -1,
  });
}

// ---------------------------------------------------------------------------
// Team / project setup (UI, same steps as tests/e2e/itf-reconnect.spec.ts)

export const teamCard = (page: Page, name: string) =>
  page.locator('#TeamItem').filter({ hasText: name });

export async function createTeam(page: Page, team: string): Promise<void> {
  await page.locator('#TeamActAdd').click();
  await page.locator('#teamDialog').waitFor({ state: 'visible' });
  await page.locator('#teamName').fill(team);
  await page.locator('#teamCommit').click();
  await teamCard(page, team).waitFor({ state: 'visible', timeout: 60_000 });
  await waitQueueEmpty(page, 90_000);
}

/** A scripture project with SECTIONS sections of one passage each, left open. */
export async function createProject(
  page: Page,
  team: string,
  project: string
): Promise<void> {
  console.log(`  creating project ${project}`);
  await teamCard(page, team).locator('[id^="teamAdd-"]').click();
  await page.locator('#projectSettings').waitFor({ state: 'visible' });
  await page.locator('#project-name').fill(project);
  await page.getByRole('radio', { name: 'Scripture' }).click();
  await page.locator('#lang-bcp47').click();
  const languagePicker = page.locator('#LanguagePicker');
  await languagePicker.waitFor({ state: 'visible' });
  await languagePicker.locator('#language').fill('en');
  // The dialog remembers the last language; then there is no list to pick from.
  await languagePicker
    .getByRole('button', { name: /^English/ })
    .first()
    .click({ timeout: 10_000 })
    .catch(() => {});
  const pickerSave = languagePicker.getByRole('button', { name: 'Save' });
  if (await pickerSave.isVisible().catch(() => false))
    await pickerSave.click({ timeout: 10_000 }).catch(() => {});
  await languagePicker.waitFor({ state: 'hidden' });
  await page.locator('#primaryAction').click();
  console.log('  project dialog saved');

  // The project opens on its plan sheet; add the sections through Orbit,
  // online, the way the plan sheet's save does (AddRecord + plan/section links).
  await page
    .locator('#planSheetAddSec')
    .waitFor({ state: 'visible', timeout: 60_000 });
  console.log('  plan sheet open');
  await waitQueueEmpty(page, 60_000);
  await withTimeout(
    page.evaluate(addSections, { projectName: project, count: SECTIONS }),
    120_000,
    'addSections'
  );
  console.log('  sections added');
  await waitQueueEmpty(page, 180_000);
  // Every new record has its server id before the network goes down.
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const { coordinator } = await import(
            /* @vite-ignore */ '/src/schema.tsx' as string
          );
          const memory = coordinator.getSource('memory');
          return ['section', 'passage', 'plan'].every((t) =>
            memory.cache
              .getRecordsSync(t)
              .every((r: { id: string }) =>
                memory.keyMap.idToKey(t, 'remoteId', r.id)
              )
          );
        }),
      { timeout: 60_000 }
    )
    .toBe(true);
}

/** page.evaluate has no timeout of its own. */
export const withTimeout = <T>(
  p: Promise<T>,
  ms: number,
  what: string
): Promise<T> =>
  Promise.race([
    p,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`${what} timed out`)), ms)
    ),
  ]);

export async function waitQueueEmpty(
  page: Page,
  timeout: number
): Promise<void> {
  await expect
    .poll(
      () =>
        withTimeout(
          page.evaluate(async () => {
            const { coordinator } = await import(
              /* @vite-ignore */ '/src/schema.tsx' as string
            );
            return coordinator.getSource('remote')?.requestQueue?.length ?? 0;
          }),
          20_000,
          'queue length'
        ).catch(() => -1),
      { timeout, intervals: [500] }
    )
    .toBe(0);
}

// ---------------------------------------------------------------------------
// Waiting for "all on server and confirmed"

/**
 * Polls the device until nothing is left to send, then the server until it
 * holds every take once and every edit. Returns when both are true (or the
 * timeout passes, with the last server check).
 */
export async function waitUntilConfirmed(
  page: Page,
  args: {
    seed: SeedResult;
    token: () => string;
    localDone: (s: LocalState) => boolean;
    timeoutMs: number;
    onProgress?: (s: LocalState) => Promise<void> | void;
    /** Extra detail for the progress log line. */
    detail?: () => unknown;
  }
): Promise<{
  confirmed: boolean;
  /** When the device first had nothing left to send, in the run that was confirmed. */
  doneAt?: number;
  /** When the takes, and when the queued edits, were last seen all sent. */
  takesDoneAt?: number;
  queueDoneAt?: number;
  check?: ServerCheck;
  local?: LocalState;
}> {
  const deadline = Date.now() + args.timeoutMs;
  let local: LocalState | undefined;
  let check: ServerCheck | undefined;
  let doneAt: number | undefined;
  let lastLog = Date.now();
  let lastCheckLog = 0;
  let takesDoneAt: number | undefined;
  let queueDoneAt: number | undefined;
  while (Date.now() < deadline) {
    local = await page
      .evaluate(localState, args.seed.projectId)
      .catch(() => undefined);
    if (local) await args.onProgress?.(local);
    if (local) {
      const takesLeft = local.uploadPending + local.desktopPending;
      takesDoneAt = takesLeft === 0 ? (takesDoneAt ?? Date.now()) : undefined;
      queueDoneAt = local.queue === 0 ? (queueDoneAt ?? Date.now()) : undefined;
    }
    if (local && Date.now() - lastLog > 10_000) {
      lastLog = Date.now();
      console.log(
        `  waiting: ${JSON.stringify(local)} ${JSON.stringify(args.detail?.() ?? '')}`
      );
    }
    if (local && args.localDone(local)) {
      doneAt ??= Date.now();
      check = await page
        .evaluate(checkServer, {
          host: API_HOST,
          token: args.token(),
          planRemoteId: args.seed.planRemoteId,
          files: args.seed.files,
          edits: args.seed.edits,
        })
        .catch(() => undefined);
      if (check && check.lost.length === 0 && check.editsWrong.length === 0)
        return {
          confirmed: true,
          doneAt,
          takesDoneAt,
          queueDoneAt,
          check,
          local,
        };
      if (Date.now() - lastCheckLog > 15_000) {
        lastCheckLog = Date.now();
        console.log(
          `  server not confirmed: ${check ? JSON.stringify({ ...check, lost: check.lost.slice(0, 3), editsWrong: check.editsWrong.slice(0, 3) }) : 'check failed'}`
        );
      }
      // Not on the server yet: the clock keeps running from now.
      doneAt = undefined;
      await new Promise((r) => setTimeout(r, 3000));
      continue;
    }
    doneAt = undefined;
    await new Promise((r) => setTimeout(r, 250));
  }
  return { confirmed: false, check, local };
}

/**
 * Downloads the audio of a few takes from S3 (from node, so CORS does not
 * apply) to show the bytes, not only the rows, reached the cloud.
 */
export async function sampleAudioBytes(
  page: Page,
  ids: string[],
  token: string
): Promise<number[]> {
  const out: number[] = [];
  for (const id of ids) {
    try {
      const r = await page.request.get(
        `${API_HOST}/api/mediafiles/${id}/fileurl`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const body = JSON.stringify(await r.json());
      const url = /"(https:[^"]+)"/.exec(body)?.[1]?.replace(/\u0026/g, '&');
      if (!url) {
        out.push(-1);
        continue;
      }
      if (out.length === 0) console.log(`  audio object: ${url.split('?')[0]}`);
      const audio = await page.request.get(url);
      out.push(audio.ok() ? (await audio.body()).length : -audio.status());
    } catch {
      out.push(-1);
    }
  }
  return out;
}

/** The final, slower look for losses and duplicates, after things settle. */
export async function finalServerCheck(
  page: Page,
  seed: SeedResult,
  token: string
) {
  return page.evaluate(checkServer, {
    host: API_HOST,
    token,
    planRemoteId: seed.planRemoteId,
    files: seed.files,
    edits: seed.edits,
  });
}

// ---------------------------------------------------------------------------
// Results

export interface Measurement {
  platform: 'web' | 'desktop';
  path: SyncPath;
  takes: number;
  edits: number;
  condition: Condition;
  run: number;
  /** Network restored → all on the server and confirmed. */
  totalMs: number | null;
  /**
   * Restored → every edit on the server: per-item, the last replayed PATCH;
   * ITF, the import confirmed ('sent').
   */
  editsMs?: number;
  /** Per-item: restored → last take sent / queue empty. */
  takesMs?: number;
  queueMs?: number;
  confirmed: boolean;
  lost: number;
  duplicated: number;
  missingAudio?: number;
  /** "name: id/offline-id/date-created | ..." of each duplicated take. */
  duplicates?: string[];
  /** Bytes downloaded from S3 for the first takes (32,044 each when whole). */
  audioSample?: number[];
  editsWrong: number;
  seedMs: number;
  queueAtStart: number;
  itfBytes?: number;
  itfRecords?: number;
  /** Web ITF: Upload Pending takes whose audio the export read into the zip. */
  itfAudioTakes?: number;
  phases?: { status: string; atMs: number }[];
  requests?: Record<string, number>;
  /** HTTP errors and ITF console errors seen during the sync. */
  errors?: string[];
  leftLocal?: LocalState;
  note?: string;
  at: string;
  machine: string;
}

export const RESULTS_FILE = path.join(
  __dirname,
  'results',
  'sync-measurements.jsonl'
);

export function recordResult(m: Omit<Measurement, 'at' | 'machine'>): void {
  const row: Measurement = {
    ...m,
    at: new Date().toISOString(),
    machine: `${os.cpus()[0]?.model ?? 'cpu'} x${os.cpus().length}, ${Math.round(os.totalmem() / 2 ** 30)} GB, ${os.platform()} ${os.release()}`,
  };
  fs.mkdirSync(path.dirname(RESULTS_FILE), { recursive: true });
  fs.appendFileSync(RESULTS_FILE, JSON.stringify(row) + '\n');
  console.log(
    `RESULT ${row.platform} ${row.path} n=${row.takes} ${row.condition}: ` +
      `${row.totalMs === null ? 'not confirmed' : `${(row.totalMs / 1000).toFixed(1)} s`} ` +
      `lost=${row.lost} dup=${row.duplicated} editsWrong=${row.editsWrong}`
  );
}
