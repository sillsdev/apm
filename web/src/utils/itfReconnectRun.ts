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
  holdRemoteQueue,
  releaseRemoteQueueOnReconnect,
  requeueDeferredTasks,
  waitForQueueIdle,
} from './remoteQueueHold';

/**
 * TT-7911: an ITF built and sent when a running session gets its connection
 * back, instead of replaying the queued offline edits it carries.
 *
 * One run at a time for the whole app: several useCheckOnline instances can
 * see the same reconnect. The React side (ItfReconnectProvider) registers a
 * runner with the export/upload it needs and renders the status; useCheckOnline
 * starts a run. Desktop registers a runner that runs whenever needItfSync is
 * set. TT-7913: web registers one with the catch-up steps (checkDue and
 * settleImport, see webCatchUp); it runs on every web reconnect, and below
 * the catch-up threshold it only does the per-item replay.
 */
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
  /**
   * TT-7913 web catch-up; desktop leaves these out. checkDue decides on each
   * run whether the backlog takes the ITF (true) or the per-item replay.
   */
  checkDue?: (remote: JSONAPISource | undefined) => Promise<boolean>;
  /**
   * After a confirmed import, once the queue is released (its pull queries
   * through the request queue) but while the run still counts as running
   * (so the Upload Pending drain keeps waiting).
   */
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

/**
 * TT-7913: a run is under way, from the reconnect edge (before checkDue has
 * decided between per-item and an ITF) until it settles. The Upload Pending
 * drain waits meanwhile, so no take goes both per item and in the ITF.
 */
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
    // TT-7913 (R3): confirmed, so the queued tasks it carried were sent; the
    // ones it could not carry and edits queued since replay below.
    const deferred = await markItfImported(remote, file);
    // TT-7904: a snapshot ITF's offline-mode deletes were sent.
    forgetOfflineDeletes(file.offlineDeletes);
    // TT-7904: released before the settle, whose pull queries through this
    // same request queue and would wait behind the hold for ever. Safe: no
    // task left in the queue names a record the ITF created
    // (collectQueueChanges), and the run still counts as busy, so the
    // Upload Pending drain waits until the ITF's takes are settled.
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
    if (deferred.length > 0)
      await settleAfter(current, async () => {
        await requeueDeferredTasks(remote, deferred);
        await current.replay(remote);
      });
  } catch (err: unknown) {
    // Cancelled or failed: needItfSync stays set so the next reconnect or
    // start tries the ITF again, but the queue is released and replayed now
    // rather than left parked, so later edits are not stuck behind it. An
    // edit replayed here may also be in that next ITF (accepted trade-off).
    if (controller.signal.aborted) {
      setStatus('cancelled');
    } else {
      current.reportError(err);
      setStatus('failed');
    }
    await replayInstead();
  } finally {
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

/**
 * Called on useCheckOnline's offline→online edge. True when an ITF is
 * running or was started, in which case the caller must not replay the queue.
 * Always ends the hold taken at the disconnect: a run started here took its
 * own hold synchronously (before its first await) and releases it when it
 * settles; otherwise the caller replays the queue as before.
 */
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

/**
 * TT-7913: a run outside the reconnect runner (the desktop startup ITFs,
 * startupItf) shows in the same status panel, with the same Cancel, and the
 * leave gate waits for it. `work` must settle with its outcome; a rejection
 * shows as failed and is passed on.
 */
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
