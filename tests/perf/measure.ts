/**
 * TT-7909: one measurement, shared by the web and desktop specs.
 *
 * Fresh project → network drops → backlog made with the app's own code → the
 * app notices the drop → the path is forced → network back (clock starts) →
 * the app syncs by itself → stop when nothing is left on the device and the
 * server holds every take once and every edit.
 */
import type { CDPSession, Page } from '@playwright/test';
import {
  DROP_MS,
  EDITS_PER_TAKE,
  TIMEOUT_MIN,
  createProject,
  finalServerCheck,
  forcePath,
  recordResult,
  sampleAudioBytes,
  setNetwork,
  syntheticWav,
  waitUntilConfirmed,
  type Condition,
  type RequestLog,
  type SyncPath,
  type TokenWatcher,
} from './syncHarness';
import {
  itfPhases,
  localState,
  recordItfPhases,
  seedBacklog,
  type LocalState,
} from './inPage';

const wav = syntheticWav().toString('base64');
const running = (s: string) =>
  s === 'exporting' || s === 'uploading' || s === 'applying';

export interface MeasureEnv {
  platform: 'web' | 'desktop';
  page: Page;
  cdp: CDPSession;
  tokens: TokenWatcher;
  requests: RequestLog;
  team: string;
  project: string;
  goHome: () => Promise<void>;
  /** Desktop: send the Pending Uploads takes (Retry all). */
  sendTakes?: () => Promise<void>;
}

export async function measure(
  env: MeasureEnv,
  syncPath: SyncPath,
  takes: number,
  condition: Condition,
  run: number
): Promise<void> {
  const { page, cdp, tokens, requests, platform } = env;
  const throttled = condition === 'highRtt';
  await setNetwork(cdp, { offline: false, throttled: false });
  await env.goHome();
  await createProject(page, env.team, env.project);
  const token = await tokens.get();

  // 1. The network drops during an online session; work goes on.
  await setNetwork(cdp, { offline: true, throttled: false });
  await page.waitForFunction(() => !navigator.onLine);
  const seed = await page.evaluate(seedBacklog, {
    projectName: env.project,
    takes,
    editsPerTake: EDITS_PER_TAKE,
    tag: env.project.replace(/\s+/g, '_'),
    wavBase64: wav,
    mode: platform === 'web' ? ('web' as const) : ('desktopPending' as const),
  });
  console.log(
    `seeded ${takes} takes + ${seed.editCount} edits in ${seed.seedMs} ms; queue=${seed.queueLength}`
  );
  // A real offline session lasts long enough for the app to notice it
  // (useCheckOnline's AmIOnline poll, every 5 s while the queue is not
  // empty). Its offline→online edge is what starts either path.
  await page.waitForFunction(
    () => localStorage.getItem('connected') === 'false',
    null,
    { timeout: 60_000 }
  );

  // 2. Which path the reconnect takes, whatever N says.
  await forcePath(page, syncPath);
  if (platform === 'desktop') {
    // Desktop sends the queue-built ITF when needItfSync is set (TT-7905 sets
    // it at the drop); without it the reconnect replays the queue.
    await page.evaluate((itf) => {
      if (itf) localStorage.setItem('needItfSync', 'true');
      else localStorage.removeItem('needItfSync');
    }, syncPath === 'itf');
  }
  await page.evaluate(recordItfPhases);

  // 3. The network comes back. The clock starts.
  requests.start();
  const t0 = Date.now();
  await setNetwork(cdp, { offline: false, throttled });
  if (env.sendTakes) void env.sendTakes();

  let dropped = false;
  let dropDone: Promise<void> | undefined;
  let dropFinished = false;
  let retriedAfterDrop = false;
  let sawItf = false;
  let lastTakesLeft = -1;
  let lastTakesMove = Date.now();
  let resends = 0;
  const drop = async () => {
    dropped = true;
    console.log(`dropping the connection at ${Date.now() - t0} ms`);
    await setNetwork(cdp, { offline: true, throttled });
    await new Promise((r) => setTimeout(r, DROP_MS));
    await setNetwork(cdp, { offline: false, throttled });
  };
  const takesLeft = (s: LocalState) =>
    platform === 'web' ? s.uploadPending : s.desktopPending;

  const result = await waitUntilConfirmed(page, {
    seed,
    token: () => tokens.token || token,
    timeoutMs: (takes >= 500 ? 3 : 1) * TIMEOUT_MIN * 60_000,
    detail: () => requests.snapshot(),
    localDone: (s) =>
      s.queue === 0 &&
      takesLeft(s) === 0 &&
      !running(s.itfStatus) &&
      (syncPath === 'perItem' ||
        sawItf ||
        running(s.itfStatus) ||
        s.itfStatus === 'sent') &&
      (!dropped || dropFinished),
    onProgress: async (s) => {
      if (running(s.itfStatus) || s.itfStatus === 'sent') sawItf = true;
      if (condition === 'drop' && !dropped) {
        const halfway =
          syncPath === 'perItem'
            ? takesLeft(s) <= takes / 2
            : s.itfStatus === 'uploading' || s.itfStatus === 'applying';
        if (halfway)
          dropDone = drop().then(() => {
            dropFinished = true;
          });
      }
      // Desktop: press Retry all again if nothing moved for 30 s (a dialog
      // may have covered the button, or the drop cut the batch short).
      if (env.sendTakes && takesLeft(s) > 0) {
        if (takesLeft(s) !== lastTakesLeft) {
          lastTakesLeft = takesLeft(s);
          lastTakesMove = Date.now();
        } else if (Date.now() - lastTakesMove > 30_000 && resends < 5) {
          resends += 1;
          lastTakesMove = Date.now();
          console.log(`  Retry all again (${resends})`);
          void env.sendTakes();
        }
      }
      // Desktop: after the drop the user presses Retry all again.
      if (
        env.sendTakes &&
        dropFinished &&
        !retriedAfterDrop &&
        takesLeft(s) > 0
      ) {
        retriedAfterDrop = true;
        void env.sendTakes();
      }
    },
  });
  const totalMs = result.confirmed && result.doneAt ? result.doneAt - t0 : null;
  await dropDone;
  const reqs = requests.stop();
  // Let anything late land, then look for losses and duplicates.
  await new Promise((r) => setTimeout(r, 5000));
  const check = await finalServerCheck(page, seed, tokens.token || token);
  const left = await page.evaluate(localState, seed.projectId);
  const audioSample = await sampleAudioBytes(
    page,
    check.sampleIds,
    tokens.token || token
  );
  const phases = (await page.evaluate(itfPhases)).map((p) => ({
    status: p.status,
    atMs: p.at - t0,
  }));
  recordResult({
    platform,
    path: syncPath,
    takes,
    edits: seed.editCount,
    condition,
    run,
    totalMs,
    editsMs:
      syncPath === 'itf'
        ? [...phases].reverse().find((p) => p.status === 'sent')?.atMs
        : reqs.lastPatchMs >= 0
          ? reqs.lastPatchMs
          : undefined,
    takesMs: result.takesDoneAt ? result.takesDoneAt - t0 : undefined,
    queueMs: result.queueDoneAt ? result.queueDoneAt - t0 : undefined,
    confirmed: result.confirmed,
    lost: check.lost.length,
    duplicated: check.duplicated.length,
    missingAudio: check.missingAudio.length,
    audioSample,
    duplicates: check.duplicated,
    editsWrong: check.editsWrong.length,
    seedMs: seed.seedMs,
    queueAtStart: seed.queueLength,
    phases,
    requests: reqs,
    errors: requests.errors.length ? [...requests.errors] : undefined,
    leftLocal: left,
    note:
      syncPath === 'itf' && !sawItf
        ? 'forced ITF but no ITF ran'
        : syncPath === 'perItem' && phases.some((p) => running(p.status))
          ? 'forced per-item but an ITF ran'
          : undefined,
  });
  console.log(
    `  server: missingAudio=${check.missingAudio.length} audio bytes=${audioSample.join(',')} phases=${JSON.stringify(phases)}`
  );
  if (requests.errors.length) console.log('  errors:', requests.errors);
  if (check.duplicated.length) console.log('  duplicated:', check.duplicated);
  if (check.editsWrong.length)
    console.log('  edits wrong:', check.editsWrong.slice(0, 5));
  await setNetwork(cdp, { offline: false, throttled: false });
}

/**
 * Closes what a run can leave open: the ITF change report (the server's
 * conflict report, a known server-side issue these runs ignore), the "sent"
 * notice, or the Pending Uploads dialog.
 */
export async function closeDialogs(page: Page): Promise<void> {
  for (let i = 0; i < 3; i++) {
    const dialog = page.getByRole('dialog').last();
    if (!(await dialog.isVisible().catch(() => false))) break;
    const close = dialog.getByRole('button', { name: /^close$/i }).last();
    if (await close.isVisible().catch(() => false))
      await close.click({ timeout: 5_000 }).catch(() => {});
    else await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(300);
  }
}
