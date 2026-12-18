import type JSONAPISource from '@orbit/jsonapi';
import type { Task } from '@orbit/core';
import logError, { Severity } from './logErrorService';
import bugsnagClient from '../auth/bugsnagClient';

/**
 * TT-7911: while an ITF holding queued offline edits is built and sent, the
 * remote queue must not replay them (no duplicates). The replay paths
 * (orbitReset, updateError's retry timer, queryError) check the hold before
 * calling `requestQueue.retry()`, which ignores autoProcess. TT-7904: a
 * replay already running stops before its next task (gateRemoteQueue).
 *
 * Two owners can hold at once: the disconnect that makes an ITF due (held
 * until the reconnect edge) and the ITF run itself. The queue is held until
 * every holder has released. The hold lives in memory only; a restart starts
 * unheld and the startup ITF settles the persisted queue.
 */
type RequestQueue = JSONAPISource['requestQueue'];
type QueueProcessor = NonNullable<RequestQueue['currentProcessor']>;

const holders = new Set<symbol>();
const heldQueues = new Set<RequestQueue>();
/** Bumped when a hold begins, so a retry timer from before it can tell. */
let holdGeneration = 0;
/** Resolved when the last holder releases; created on first need. */
let released: { promise: Promise<void>; resolve: () => void } | undefined;

export const isRemoteQueueHeld = () => holders.size > 0;

const whenReleased = () => {
  if (!released) {
    let resolve = () => undefined as void;
    const promise = new Promise<void>((r) => {
      resolve = r;
    });
    released = { promise, resolve };
  }
  return released.promise;
};

export const getRemoteQueueHoldGeneration = () => holdGeneration;

/** Stops the remote queue sending until the returned release is called. */
export const holdRemoteQueue = (remote: JSONAPISource | undefined) => {
  const holder = Symbol('remote-queue-hold');
  if (holders.size === 0) holdGeneration += 1;
  holders.add(holder);
  const queue = remote?.requestQueue;
  if (queue) {
    heldQueues.add(queue);
    // autoProcess off: an edit pushed meanwhile waits behind the held tasks
    // instead of being sent ahead of them.
    queue.autoProcess = false;
  }
  return () => {
    if (!holders.delete(holder) || holders.size > 0) return;
    heldQueues.forEach((q) => {
      q.autoProcess = true;
    });
    heldQueues.clear();
    released?.resolve();
    released = undefined;
  };
};

/**
 * Processors the gate let through: their send starts within a few
 * microtasks, so waitForQueueIdle waits for them as if already started.
 * Keyed to the settlement, which `retry()` replaces when it resets one.
 */
const admitted = new WeakMap<QueueProcessor, Promise<unknown>>();

const nextMacrotask = () => new Promise((r) => setTimeout(r, 0));

/** Never settles: parks a TaskQueue chain that has been superseded. */
const parked = new Promise<never>(() => undefined);

/**
 * TT-7904: autoProcess alone does not stop a replay already running; Orbit's
 * TaskQueue goes on to the next task without reading it (`_settleEach`). It
 * does await every `beforeTask` listener first, so this one keeps the next
 * task waiting while the queue is held. Installed once per remote, where it
 * is created. Returns the listener's removal.
 *
 * After the release, Orbit sends the task it captured without checking that
 * it is still current. So the listener waits a macrotask, for the releaser's
 * own replay (orbitReset's `retry()`) to run, and then parks this chain if
 * the queue moved on meanwhile: the task left the queue (a confirmed ITF
 * carried it, or a skip), or `retry()` reset it and a newer chain sends it.
 * Letting the old chain go on would send that task a second time.
 */
export const gateRemoteQueue = (queue: RequestQueue) =>
  queue.on('beforeTask', async () => {
    const processor = queue.currentProcessor;
    if (!processor) return;
    if (isRemoteQueueHeld()) {
      const settlement = processor.settle();
      while (isRemoteQueueHeld()) await whenReleased();
      await nextMacrotask();
      const superseded =
        queue.currentProcessor !== processor ||
        processor.settle() !== settlement ||
        processor.settled;
      if (superseded) return parked;
    }
    admitted.set(processor, processor.settle());
  });

/**
 * TT-7904: resolves once no task of `queue` is on its way to the server, so
 * an ITF built after it does not carry a task also sent per item. Call it
 * while holding the queue, so the gate stops the next task. Never rejects:
 * a failed task stays at the head, where the ITF or the replay picks it up.
 * Waits on the task's own settlement, not `process()` (which starts sending)
 * or `retry()` (which would send it again).
 */
export const waitForQueueIdle = async (queue: RequestQueue | undefined) => {
  const inFlight = () => {
    const p = queue?.currentProcessor;
    if (!p || p.settled) return undefined;
    return p.started || admitted.get(p) === p.settle() ? p : undefined;
  };
  for (let p = inFlight(); p; p = inFlight()) {
    await p.settle().catch(() => undefined);
  }
};

let releaseDisconnectHold: (() => void) | undefined;

/**
 * Held from the disconnect that makes an ITF due, so a retry timer firing
 * after the network returns but before the reconnect edge is noticed cannot
 * send an edit the ITF then sends again. Repeated disconnects keep one hold:
 * the new one is taken before the old is released, so the queue never
 * resumes in between (and a remote recreated by a re-login is held too).
 */
export const holdRemoteQueueUntilReconnect = (
  remote: JSONAPISource | undefined
) => {
  const previous = releaseDisconnectHold;
  releaseDisconnectHold = holdRemoteQueue(remote);
  previous?.();
};

/** True while the hold taken at a disconnect waits for the reconnect edge. */
export const isRemoteQueueHeldUntilReconnect = () =>
  releaseDisconnectHold !== undefined;

/** The reconnect edge ends the disconnect hold; an ITF it started keeps its own. */
export const releaseRemoteQueueOnReconnect = () => {
  const release = releaseDisconnectHold;
  releaseDisconnectHold = undefined;
  release?.();
};

/** A queued task's id (its transform id), read from a task persisted in
 *  IndexedDB; undefined for a malformed one. */
export const queuedTaskId = (task: Task): string | undefined => {
  const data: unknown = task.data;
  if (typeof data !== 'object' || data === null) return undefined;
  const { id } = data as { id?: unknown };
  return typeof id === 'string' && id !== '' ? id : undefined;
};

/**
 * TT-7913: why a task's own promise rejects when the queue is rebuilt: its
 * edit went in a confirmed ITF, or the task is queued again behind it.
 * Nothing to report.
 */
export class RemovedFromQueue extends Error {
  constructor() {
    super('Removed from the remote queue (sent in an ITF, or queued again)');
    this.name = 'RemovedFromQueue';
  }
}

/**
 * The remote-update strategy's catch: a task removed by the rebuild is no
 * error; anything else is passed on as before.
 */
export const ignoreRemovedFromQueue = (error: unknown): void => {
  if (error instanceof Error && error.name === 'RemovedFromQueue') return;
  throw error;
};

/**
 * What a queue rewrite must leave: `keep` in order at the front, then any
 * other task that is not in `sentIds`. Stored beside the queue before the
 * rewrite starts and removed once it is done, so a restart part-way through
 * can finish it (recoverItfQueueRewrite) instead of losing the kept tasks.
 */
interface QueueRewrite {
  sentIds: string[];
  keep: Task[];
  /** Out of the queue until the pull; the record stays until they are back. */
  deferred?: Task[];
}

const rewriteKey = (queueName: string) => `${queueName}-itf-rewrite`;

const isQueueRewrite = (value: unknown): value is QueueRewrite => {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    Array.isArray(v.sentIds) &&
    v.sentIds.every((id) => typeof id === 'string') &&
    Array.isArray(v.keep) &&
    (v.deferred === undefined || Array.isArray(v.deferred))
  );
};

/** A task's identity: its transform id, or its content when it has none. */
const taskSignature = (task: Task) =>
  queuedTaskId(task) ?? JSON.stringify(task);

/** The queue's bucket and name, when it persists (it does in the app). */
const storageOf = (queue: RequestQueue) => {
  const { bucket, name } = queue;
  return bucket && name ? { bucket, key: rewriteKey(name), name } : undefined;
};

/**
 * Makes the queue `rewrite.keep` followed by every task added since the
 * rewrite began. TaskQueue cannot remove a task from the middle, so the
 * tasks there now leave from the front and the kept ones go back in front.
 * An edit pushed meanwhile joins the end and is never removed. Each removed
 * task's promise is handled first: TaskQueue#clear's rejections went
 * unhandled for tasks restored from the bucket (TT-7909 finding 4), and
 * Bugsnag keeps only 10 events a session.
 */
const rewriteQueue = async (queue: RequestQueue, rewrite: QueueRewrite) => {
  // Counted before any await, as `rewrite` was built from these same tasks:
  // a task pushed from here on is not among them and stays.
  const present = queue.length;
  const storage = storageOf(queue);
  // Durable first: from here a restart finishes the rewrite instead.
  if (storage) await storage.bucket.setItem(storage.key, rewrite as never);
  for (let n = 0; n < present; n++) {
    // The rejection below is on purpose; see RemovedFromQueue.
    queue.currentProcessor?.settle().catch(() => undefined);
    await queue.shift(new RemovedFromQueue());
  }
  for (const task of [...rewrite.keep].reverse()) {
    // unshift() settles when the task is eventually sent; a send failure is
    // handled by the remote-update-fail strategy, not here.
    queue.unshift(task).catch(() => undefined);
  }
  await queue.reified;
  if (storage) {
    // unshift() can't be awaited for its write, so store the result here;
    // only then is the rewrite record no longer needed.
    await storage.bucket.setItem(storage.name, queue.entries as never);
    if (!rewrite.deferred?.length) await storage.bucket.removeItem(storage.key);
  }
};

/**
 * TT-7913 (R3): once the server confirms a queue-built ITF, the queued tasks
 * it carried (`taskIds`) were sent, so they leave the queue instead of
 * replaying. Tasks it could not carry, and edits queued after it was built or
 * while this runs, stay in order for the caller to replay; if the app closes
 * part-way, recoverItfQueueRewrite finishes the job on the next start.
 * Never sends anything itself and never throws: a failure is reported and the
 * queue then replays on top of the ITF, which the import tolerates.
 */
export const clearQueuedEditsSentByItf = async (
  remote: JSONAPISource | undefined,
  taskIds: readonly string[],
  queuedIds?: readonly string[]
): Promise<Task[]> => {
  const queue = remote?.requestQueue;
  if (!queue) return [];
  const autoProcess = queue.autoProcess;
  let deferred: Task[] = [];
  try {
    await queue.reified;
    const sent = new Set(taskIds);
    const atBuild = queuedIds && new Set(queuedIds);
    const left = queue.entries.filter((t) => {
      const id = queuedTaskId(t);
      return id === undefined || !sent.has(id);
    });
    const later = (t: Task) => {
      const id = queuedTaskId(t);
      return atBuild !== undefined && id !== undefined && !atBuild.has(id);
    };
    const keep = left.filter((t) => !later(t));
    deferred = left.filter(later);
    if (keep.length === queue.length) return [];
    // With autoProcess off nothing is sent while the queue is rebuilt.
    queue.autoProcess = false;
    await rewriteQueue(queue, { sentIds: [...sent], keep, deferred });
  } catch (error) {
    reportError(error);
  } finally {
    queue.autoProcess = autoProcess;
  }
  return deferred;
};

/** Deferred tasks go back at the end, unsent (the caller replays), and the
 *  rewrite record is dropped. Never throws. */
export const requeueDeferredTasks = async (
  remote: JSONAPISource | undefined,
  deferred: readonly Task[]
) => {
  const queue = remote?.requestQueue;
  if (!queue || deferred.length === 0) return;
  const autoProcess = queue.autoProcess;
  try {
    await queue.reified;
    // A rewrite that failed before removing them left them in place.
    const present = new Set(queue.entries.map(taskSignature));
    queue.autoProcess = false;
    for (const task of deferred) {
      // Settles when sent; remote-update-fail handles a send failure.
      if (!present.has(taskSignature(task)))
        queue.push(task).catch(() => undefined);
    }
    await queue.reified;
    const storage = storageOf(queue);
    if (storage) {
      await storage.bucket.setItem(storage.name, queue.entries as never);
      await storage.bucket.removeItem(storage.key);
    }
  } catch (error) {
    reportError(error);
  } finally {
    queue.autoProcess = autoProcess;
  }
};

const reportError = (error: unknown) =>
  logError(
    Severity.error,
    bugsnagClient,
    error instanceof Error ? error : new Error(String(error))
  );

/**
 * True when a queue rewrite was cut short (see QueueRewrite). Read before
 * the remote is created, so its queue does not start sending tasks an ITF
 * already carried. `queueName` is the remote's, plus `-requests`.
 */
export const hasInterruptedQueueRewrite = async (
  bucket: { getItem: (key: string) => Promise<unknown> },
  queueName: string
) => {
  try {
    return (await bucket.getItem(rewriteKey(queueName))) !== undefined;
  } catch (error) {
    reportError(error);
    return false;
  }
};

/**
 * Startup: finishes a queue rewrite the app closed during. The queue then
 * holds the kept tasks, in order, then every other unsent task. Safe to run
 * again if the app closes during this too. Never throws.
 */
export const recoverItfQueueRewrite = async (
  remote: JSONAPISource | undefined
) => {
  const queue = remote?.requestQueue;
  const storage = queue && storageOf(queue);
  if (!queue || !storage) return;
  const autoProcess = queue.autoProcess;
  try {
    await queue.reified;
    const saved: unknown = await storage.bucket.getItem(storage.key);
    if (saved === undefined) return;
    if (!isQueueRewrite(saved)) {
      await storage.bucket.removeItem(storage.key);
      throw new Error('unreadable remote queue rewrite record; removed');
    }
    const sent = new Set(saved.sentIds);
    const deferred = saved.deferred ?? [];
    const listed = new Set([...saved.keep, ...deferred].map(taskSignature));
    const rest = queue.entries.filter((t) => {
      const id = queuedTaskId(t);
      return (
        !(id !== undefined && sent.has(id)) && !listed.has(taskSignature(t))
      );
    });
    queue.autoProcess = false;
    // Everything to keep goes in the record, so this run is safe to cut short.
    await rewriteQueue(queue, {
      sentIds: saved.sentIds,
      keep: [...saved.keep, ...deferred, ...rest],
    });
  } catch (error) {
    reportError(error);
  } finally {
    queue.autoProcess = autoProcess;
  }
};
