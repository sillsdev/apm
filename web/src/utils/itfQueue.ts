import type JSONAPISource from '@orbit/jsonapi';
import type { Task } from '@orbit/core';
import type { RecordIdentity } from '@orbit/records';
import logError, { Severity } from './logErrorService';
import bugsnagClient from '../auth/bugsnagClient';
import {
  dropCarriedOps,
  isOpCarriedByItf,
  itfRecordKeys,
  taskOperations,
} from './catchUpQueue';

/**
 * TT-7911: while an ITF holding queued offline edits is built and sent, the
 * remote queue must not replay them (no duplicates). The replay paths
 * (orbitReset, updateError's retry timer, queryError) check the hold before
 * calling `requestQueue.retry()`, which ignores autoProcess.
 *
 * Two owners can hold at once: the disconnect that makes an ITF due (held
 * until the reconnect edge) and the ITF run itself. The queue is held until
 * every holder has released. The hold lives in memory only; a restart starts
 * unheld and the startup ITF settles the persisted queue.
 */
const holders = new Set<symbol>();
const heldQueues = new Set<JSONAPISource['requestQueue']>();
/** Bumped when a hold begins, so a retry timer from before it can tell. */
let holdGeneration = 0;

export const isRemoteQueueHeld = () => holders.size > 0;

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
  };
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

/** The reconnect edge ends the disconnect hold; an ITF it started keeps its own. */
export const releaseRemoteQueueOnReconnect = () => {
  const release = releaseDisconnectHold;
  releaseDisconnectHold = undefined;
  release?.();
};

export { itfRecordKeys };

/**
 * True when the ITF already sends what this queued update would: the server
 * import applies every one of its operations (see isOpCarriedByItf).
 */
export const isTaskCarriedByItf = (
  task: Task,
  carried: ReadonlySet<string>
): boolean => {
  const ops = taskOperations(task);
  return ops.length > 0 && ops.every((op) => isOpCarriedByItf(op, carried));
};

/**
 * Removes the queued edits an ITF carries, keeping every other task in order
 * for the caller to replay. Edits the ITF does not carry (a team rename, a
 * delete, a project not marked for offline, a field the server import skips)
 * would otherwise be lost. TT-7913: a task with some carried operations keeps
 * only the others.
 * Never sends anything itself and never throws: a failure is reported and the
 * queue then replays on top of the ITF, which the import tolerates.
 */
export const dropQueuedEditsCarriedByItf = async (
  remote: JSONAPISource | undefined,
  records: readonly RecordIdentity[]
) => {
  const queue = remote?.requestQueue;
  if (!queue) return;
  try {
    // Before the persisted queue is reified it can report no tasks.
    await queue.reified;
    const entries = queue.entries;
    const keep = dropCarriedOps(entries, itfRecordKeys(records));
    const same =
      keep.length === entries.length &&
      keep.every((task, i) => task === entries[i]);
    if (!same) await rebuildRemoteQueue(queue, keep);
  } catch (error) {
    logError(
      Severity.error,
      bugsnagClient,
      error instanceof Error ? error : new Error(String(error))
    );
  }
};

/**
 * Replaces the queued tasks. TaskQueue cannot remove a task from the middle,
 * so it is cleared and refilled; with autoProcess off nothing is sent while
 * the tasks go back in. Rejects when the queue cannot be cleared.
 */
export const rebuildRemoteQueue = async (
  queue: JSONAPISource['requestQueue'],
  tasks: readonly Task[]
) => {
  const autoProcess = queue.autoProcess;
  try {
    queue.autoProcess = false;
    await queue.clear();
    for (const task of tasks) {
      // push() settles when the task is eventually sent; a send failure is
      // handled by the remote-update-fail strategy, not here.
      queue.push(task).catch(() => undefined);
    }
    await queue.reified;
  } finally {
    queue.autoProcess = autoProcess;
  }
};
