import type JSONAPISource from '@orbit/jsonapi';
import type { Task } from '@orbit/core';
import type { RecordTransform } from '@orbit/records';
import logError, { Severity } from './logErrorService';
import bugsnagClient from '../auth/bugsnagClient';

// TT-7911: no replay while an ITF carrying queued edits runs; replay paths
// check the hold, as retry() ignores autoProcess. Held until every holder
// (disconnect, ITF run) releases; in memory only. See docs/offline-sync.md.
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

// Processors the gate let through start sending within microtasks, so
// waitForQueueIdle treats them as started. Keyed to the settlement, which
// `retry()` replaces when it resets one.
const admitted = new WeakMap<QueueProcessor, Promise<unknown>>();

const nextMacrotask = () => new Promise((r) => setTimeout(r, 0));

/** Never settles: parks a TaskQueue chain that has been superseded. */
const parked = new Promise<never>(() => undefined);

/** TT-7904: a running replay ignores autoProcess but awaits `beforeTask`.
 *  After release, wait a macrotask for the releaser's retry(), then park this
 *  chain if superseded (task gone or reset): it would send the task twice. */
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

/** TT-7904: so the ITF built next carries no task also sent per item. Call
 *  while held. Never rejects. Waits on the task's settlement, not `process()`
 *  (starts sending) or `retry()` (sends again). */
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

/** So a retry timer firing before the reconnect edge can't send an edit the
 *  ITF sends again. A new disconnect holds before releasing the old, so the
 *  queue never resumes between (a re-login's new remote is held too). */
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

/** TT-7913: a rebuilt queue's task rejects with this when its edit went in a
 *  confirmed ITF or is queued again. Nothing to report. */
export class RemovedFromQueue extends Error {
  constructor() {
    super('Removed from the remote queue (sent in an ITF, or queued again)');
    this.name = 'RemovedFromQueue';
  }
}

/** The remote-update strategy's catch: a task removed by the rebuild is no
 *  error; anything else is passed on. */
export const ignoreRemovedFromQueue = (error: unknown): void => {
  if (error instanceof Error && error.name === 'RemovedFromQueue') return;
  throw error;
};

// A rewrite leaves `keep` in order, then any task not in `sentIds`. Stored
// beside the queue until done, so a restart part-way can finish it
// (recoverItfQueueRewrite) instead of losing the kept tasks.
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

// TaskQueue can't remove from the middle: shift all, unshift `keep`; later
// pushes stay at the end. Removed promises are handled first, as clear() left
// them unhandled and Bugsnag keeps 10 events a session (TT-7909 finding 4).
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

/** R3 (TT-7913): carried `taskIds` leave, the rest stay in order. B1 (TT-7904):
 *  tasks not in `queuedIds` may name an ITF-created record, so they're returned
 *  for requeueDeferredTasks after the pull. Never throws. */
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

/** Adds `tasks` not already queued at the end, unsent, stores the queue, then
 *  removes the record at `doneKey`. Never throws. */
const appendMissing = async (
  queue: RequestQueue,
  tasks: readonly Task[],
  doneKey: (storage: { key: string; name: string }) => string
) => {
  const autoProcess = queue.autoProcess;
  try {
    await queue.reified;
    // A rewrite that failed before removing them left them in place.
    const present = new Set(queue.entries.map(taskSignature));
    queue.autoProcess = false;
    for (const task of tasks) {
      // Settles when sent; remote-update-fail handles a send failure.
      if (!present.has(taskSignature(task)))
        queue.push(task).catch(() => undefined);
    }
    await queue.reified;
    const storage = storageOf(queue);
    if (storage) {
      await storage.bucket.setItem(storage.name, queue.entries as never);
      await storage.bucket.removeItem(doneKey(storage));
    }
  } catch (error) {
    reportError(error);
  } finally {
    queue.autoProcess = autoProcess;
  }
};

/** Deferred tasks go back at the end, unsent (the caller replays), and the
 *  rewrite record is dropped. Never throws. */
export const requeueDeferredTasks = async (
  remote: JSONAPISource | undefined,
  deferred: readonly Task[]
) => {
  const queue = remote?.requestQueue;
  if (!queue || deferred.length === 0) return;
  await appendMissing(queue, deferred, (s) => s.key);
};

// TT-7904: the hold is released for the pull (runOnce), so edits saved from
// the ITF's import until the pull ends wait here, stored, and go in after
// the deferred ones: in the order they were made.
interface PullBarrier {
  remote: JSONAPISource;
  deferred: Task[];
  diverted: Task[];
  /** Stores of `diverted`, chained so they land in order. */
  writes: Promise<void>;
}

let barrier: PullBarrier | undefined;

const barrierKey = (queueName: string) => `${queueName}-pull-barrier`;

/** From the import until lowerPullBarrier, edits wait instead of sending.
 *  Synchronous, so no edit gets in ahead of it. */
export const raisePullBarrier = (remote: JSONAPISource | undefined) => {
  if (!remote?.requestQueue || barrier) return;
  barrier = { remote, deferred: [], diverted: [], writes: Promise.resolve() };
};

export const isPullBarrierUp = () => barrier !== undefined;

/** The tasks clearQueuedEditsSentByItf took out; they go back first. */
export const adoptDeferred = (deferred: readonly Task[]) => {
  barrier?.deferred.push(...deferred);
};

/** Edits waiting at the barrier, oldest first (none when it is down). */
export const pullBarrierTasks = (): readonly Task[] =>
  barrier ? [...barrier.deferred, ...barrier.diverted] : [];

/** The remote-update strategy's send while the barrier is up. Never rejects. */
export const divertToPullBarrier = (transform: RecordTransform) => {
  const b = barrier;
  if (!b) return Promise.resolve();
  // The task remote.update() would push.
  b.diverted.push({ type: 'update', data: transform });
  const storage = storageOf(b.remote.requestQueue);
  if (!storage) return Promise.resolve();
  const tasks = [...b.diverted];
  b.writes = b.writes
    .then(() =>
      storage.bucket.setItem(barrierKey(storage.name), tasks as never)
    )
    .catch(reportError);
  return b.writes;
};

/** After the pull: deferred, then diverted tasks go back in order, unsent
 *  (the caller replays); later edits go to the queue as usual. Never throws. */
export const lowerPullBarrier = async () => {
  const b = barrier;
  if (!b) return;
  const queue = b.remote.requestQueue;
  // Edits diverted during an append go in on the next round.
  while (b.deferred.length + b.diverted.length > 0) {
    const ahead = b.deferred.length;
    const diverted = b.diverted.length;
    await appendMissing(queue, [...b.deferred, ...b.diverted], (s) =>
      ahead > 0 ? s.key : barrierKey(s.name)
    );
    b.deferred.splice(0, ahead);
    b.diverted.splice(0, diverted);
  }
  // Same tick as the check above: nothing can be diverted after it.
  barrier = undefined;
  const storage = storageOf(queue);
  if (storage)
    await b.writes
      .then(() => storage.bucket.removeItem(barrierKey(storage.name)))
      .catch(reportError);
};

/** Startup: edits a closed app left at the barrier go back at the end.
 *  Run after recoverItfQueueRewrite. Never throws. */
export const recoverPullBarrier = async (remote: JSONAPISource | undefined) => {
  const queue = remote?.requestQueue;
  const storage = queue && storageOf(queue);
  if (!queue || !storage) return;
  try {
    const saved: unknown = await storage.bucket.getItem(
      barrierKey(storage.name)
    );
    if (saved === undefined) return;
    const tasks = Array.isArray(saved) ? (saved as Task[]) : [];
    await appendMissing(queue, tasks, (s) => barrierKey(s.name));
  } catch (error) {
    reportError(error);
  }
};

const reportError = (error: unknown) =>
  logError(
    Severity.error,
    bugsnagClient,
    error instanceof Error ? error : new Error(String(error))
  );

/** Read before the remote is created, so its queue does not send tasks an ITF
 *  already carried. `queueName` is the remote's, plus `-requests`. */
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

/** Startup: finishes a rewrite the app closed during (kept tasks in order,
 *  then every other unsent task). Safe to cut short again. Never throws. */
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
    // Deferred tasks go back now: the session that was waiting to pull is gone.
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
