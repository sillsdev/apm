import type JSONAPISource from '@orbit/jsonapi';
import { isElectron } from '../../api-variable';
import type { ItfSyncFile } from '../store/importexport/itfSyncExport';
import { forgetOfflineDeletes } from './offlineDeletes';
import {
  markItfImported,
  needItfSync,
  shouldStartItfReconnect,
} from './needItfSync';
import {
  adoptDeferred,
  holdRemoteQueue,
  releaseRemoteQueueOnReconnect,
  lowerPullBarrier,
  pullBarrierTasks,
  raisePullBarrier,
  waitForQueueIdle,
} from './remoteQueueHold';

/** TT-7911: reconnect ITF in place of replaying queued edits. One run app-wide,
 *  as several useCheckOnline can see one reconnect. TT-7913: web runs on each
 *  reconnect (per-item below the threshold); see docs/offline-sync.md. */
export type ItfReconnectStatus =
  | 'idle'
  | 'exporting'
  | 'uploading'
  | 'applying'
  | 'sent'
  | 'cancelled'
  | 'failed';

export interface ItfReconnectRunner {
  /** False while something else owns import/export (e.g. the startup sync). */
  canStart: () => boolean;
  getRemote: () => JSONAPISource | undefined;
  /** exportReconnectItf: the ITF holding the queued edits of `remote`. */
  exportItf: (
    remote: JSONAPISource | undefined
  ) => Promise<ItfSyncFile | undefined>;
  /** Resolves with the import's change report, when it sent one. */
  uploadItf: (
    file: ItfSyncFile,
    opts: { signal: AbortSignal; onApplying: () => void }
  ) => Promise<string | undefined | void>;
  /** Sends what is left in the queue (orbitReset). */
  replay: (remote: JSONAPISource | undefined) => Promise<void>;
  /** Pulls the server's view of the import (data changes). */
  afterSent: () => Promise<void>;
  /** Pauses data-change polling while the ITF runs. */
  setBusy: (busy: boolean) => void;
  reportError: (err: unknown) => void;
  /** TT-7913 web catch-up (desktop leaves these out): true when the backlog
   *  takes the ITF, false for the per-item replay. */
  checkDue?: (remote: JSONAPISource | undefined) => Promise<boolean>;
  /** After a confirmed import: the queue is released (its pull uses it), but
   *  the run still counts as running, so the Upload Pending drain waits. */
  settleImport?: (
    file: ItfSyncFile,
    report: string | undefined
  ) => Promise<void>;
}

/** The ITF is still running, so leaving a project waits for it. */
export const isItfRunning = (status: ItfReconnectStatus) =>
  status === 'exporting' || status === 'uploading' || status === 'applying';

/** Once the server is applying the ITF, stopping would leave it half done. */
export const canCancelItf = (status: ItfReconnectStatus) =>
  status === 'exporting' || status === 'uploading';

let runner: ItfReconnectRunner | undefined;
let status: ItfReconnectStatus = 'idle';
let running: Promise<void> | undefined;
let abort: AbortController | undefined;
const listeners = new Set<() => void>();

const setStatus = (next: ItfReconnectStatus) => {
  if (status === next) return;
  status = next;
  listeners.forEach((l) => l());
};

export const getItfReconnectStatus = () => status;

/** TT-7913: 0–100 for a run that knows how far it is (the desktop startup
 *  ITFs); undefined shows an indeterminate bar. */
let progress: number | undefined;
const setProgress = (next: number | undefined) => {
  if (progress === next) return;
  progress = next;
  listeners.forEach((l) => l());
};
export const getItfReconnectProgress = () => progress;

/** For useSyncExternalStore. */
export const subscribeItfReconnect = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const setItfReconnectRunner = (next: ItfReconnectRunner | undefined) => {
  runner = next;
};

/** Resolves when no ITF is running; never rejects. */
export const whenItfReconnectSettled = () => running ?? Promise.resolve();

/** TT-7913: from the reconnect edge (before checkDue decides) until settled.
 *  The Upload Pending drain waits, so no take goes both per item and in the
 *  ITF. */
export const isItfReconnectBusy = () => running !== undefined;

const settledListeners = new Set<() => void>();

/** Called each time a run settles (sent, per-item, cancelled or failed). */
export const subscribeItfReconnectSettled = (listener: () => void) => {
  settledListeners.add(listener);
  return () => {
    settledListeners.delete(listener);
  };
};

const runSettled = () => {
  running = undefined;
  settledListeners.forEach((l) => l());
};

class ItfCancelled extends Error {
  constructor() {
    super('ITF sync cancelled');
    this.name = 'AbortError';
  }
}

/** Rejects as soon as the signal aborts, even if `work` keeps going. */
export const unlessCancelled = <T>(work: Promise<T>, signal: AbortSignal) =>
  new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new ItfCancelled());
    if (signal.aborted) onAbort();
    signal.addEventListener('abort', onAbort, { once: true });
    work.then(resolve, reject).finally(() => {
      signal.removeEventListener('abort', onAbort);
    });
  });

/** Follow-up work once the ITF outcome is final: a failure here is reported
 *  but does not change that outcome. */
const settleAfter = async (
  current: ItfReconnectRunner,
  work: () => Promise<void>
) => {
  try {
    await work();
  } catch (err: unknown) {
    current.reportError(err);
  }
};

/** True when this run sends an ITF. A failed check falls back to per-item. */
const isDue = async (
  current: ItfReconnectRunner,
  remote: JSONAPISource | undefined
) => {
  if (!current.checkDue) return true;
  try {
    return await current.checkDue(remote);
  } catch (err: unknown) {
    current.reportError(err);
    return false;
  }
};

const runOnce = async (current: ItfReconnectRunner) => {
  setProgress(undefined);
  const remote = current.getRemote();
  // Hold first, before any await, so no replay can start ahead of the export.
  const release = holdRemoteQueue(remote);
  const controller = new AbortController();
  abort = controller;
  current.setBusy(true);
  /** No ITF went: replay the queue as before. */
  const replayInstead = async () => {
    release();
    await settleAfter(current, () => current.replay(remote));
  };
  try {
    // TT-7904: a replay already running may have a task on the wire; the
    // hold stops the next one, and the backlog is counted once it settles.
    await waitForQueueIdle(remote?.requestQueue);
    if (!(await isDue(current, remote))) {
      // TT-7913: a web backlog below N keeps the per-item replay.
      await replayInstead();
      return;
    }
    setStatus('exporting');
    const file = await unlessCancelled(
      current.exportItf(remote),
      controller.signal
    );
    if (!file) {
      // exportItf cleared the flag: nothing changed offline, so replay as
      // before.
      setStatus('idle');
      await replayInstead();
      return;
    }
    setStatus('uploading');
    const report = await unlessCancelled(
      current.uploadItf(file, {
        signal: controller.signal,
        onApplying: () => {
          // From here a cancel is ignored (see canCancelItf).
          if (!controller.signal.aborted) setStatus('applying');
        },
      }),
      controller.signal
    );
    // TT-7904: from here until the pull ends, new edits wait at the barrier
    // so none is sent ahead of an older deferred one.
    raisePullBarrier(remote);
    // TT-7913 (R3): confirmed, so the queued tasks it carried were sent; the
    // ones it could not carry and edits queued since replay below.
    adoptDeferred(await markItfImported(remote, file));
    // TT-7904: a snapshot ITF's offline-mode deletes were sent.
    forgetOfflineDeletes(file.offlineDeletes);
    // TT-7904: release before the settle, whose pull would wait behind the
    // hold for ever. Safe: edits that may name an ITF-created record wait at
    // the barrier, and the run is still busy, so the Upload Pending drain waits.
    release();
    const { settleImport } = current;
    if (settleImport)
      await settleAfter(current, () => settleImport(file, report || undefined));
    setStatus('sent');
    await settleAfter(current, async () => {
      await current.replay(remote);
      await current.afterSent();
    });
    // B1: edits queued since the build replay once the pull (settleImport on
    // web, afterSent on desktop) has given the ITF's new records server ids.
    if (pullBarrierTasks().length > 0)
      await settleAfter(current, async () => {
        await lowerPullBarrier();
        await current.replay(remote);
      });
  } catch (err: unknown) {
    // needItfSync stays set for the next try, but replay now so later edits
    // are not stuck; an edit replayed here may also be in that next ITF
    // (accepted trade-off).
    if (controller.signal.aborted) {
      setStatus('cancelled');
    } else {
      current.reportError(err);
      setStatus('failed');
    }
    // Edits waiting at the barrier go in first, so this replay sends them.
    await lowerPullBarrier();
    await replayInstead();
  } finally {
    // An edit left at the barrier must not be stranded.
    await lowerPullBarrier();
    release();
    current.setBusy(false);
    abort = undefined;
  }
};

/** Starts an ITF now (also the Retry button); joins one already running. */
export const runItfReconnect = (): Promise<void> => {
  if (running !== undefined) return running;
  const current = runner;
  if (!current) return Promise.resolve();
  running = runOnce(current).finally(runSettled);
  return running;
};

const startIfDue = (offline: boolean) => {
  if (running !== undefined) return true;
  if (
    !runner ||
    !shouldStartItfReconnect({
      isElectron,
      offline,
      needItf: needItfSync(),
      webCatchUp: Boolean(runner.checkDue),
    })
  )
    return false;
  if (!runner.canStart()) return false;
  // runOnce reports its own failures; the promise never rejects.
  void runItfReconnect();
  return true;
};

/** On the offline→online edge. True when an ITF runs: don't replay the queue.
 *  Always ends the disconnect hold; a run started here took its own hold
 *  before its first await. */
export const startItfOnReconnect = ({ offline }: { offline: boolean }) => {
  const started = startIfDue(offline);
  releaseRemoteQueueOnReconnect();
  return started;
};

/** Stops the ITF if the server has not started applying it. */
export const cancelItfReconnect = () => {
  if (canCancelItf(status)) abort?.abort();
};

/** Hides a finished run's result. */
export const dismissItfReconnect = () => {
  if (isItfRunning(status)) return;
  setProgress(undefined);
  setStatus('idle');
};

/** How a tracked run ended; 'idle' when it sent nothing. */
export type ItfRunOutcome = 'idle' | 'sent' | 'cancelled' | 'failed';

export interface TrackedItfRun {
  /** Aborted by the Cancel button (cancelItfReconnect). */
  signal: AbortSignal;
  /** Shows where the run is: its stage and how far along (0–100). */
  step: (stage: 'exporting' | 'uploading' | 'applying', at: number) => void;
}

/** TT-7913: desktop startup ITFs share the status panel, Cancel and leave
 *  gate. `work` must settle with its outcome; a rejection shows as failed and
 *  is passed on. */
export const trackItfRun = async <T>(
  work: (run: TrackedItfRun) => Promise<{ value: T; outcome: ItfRunOutcome }>
): Promise<T> => {
  const controller = new AbortController();
  abort = controller;
  let settled = () => undefined as void;
  running = new Promise<void>((resolve) => {
    settled = resolve;
  });
  try {
    const { value, outcome } = await work({
      signal: controller.signal,
      step: (stage, at) => {
        setProgress(at);
        setStatus(stage);
      },
    });
    if (outcome === 'idle') setProgress(undefined);
    setStatus(outcome);
    return value;
  } catch (err: unknown) {
    setStatus('failed');
    throw err;
  } finally {
    abort = undefined;
    runSettled();
    settled();
  }
};
