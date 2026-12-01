import type JSONAPISource from '@orbit/jsonapi';
import type { Task } from '@orbit/core';
import logError, { Severity } from './logErrorService';
import bugsnagClient from '../auth/bugsnagClient';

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

/** A queued task's id (its transform id), read from a task persisted in
 *  IndexedDB; undefined for a malformed one. */
export const queuedTaskId = (task: Task): string | undefined => {
  const data: unknown = task.data;
  if (typeof data !== 'object' || data === null) return undefined;
  const { id } = data as { id?: unknown };
  return typeof id === 'string' && id !== '' ? id : undefined;
};

/** Ids of the tasks queued now; the ITF exported next holds their edits. */
export const queuedTaskIds = async (
  remote: JSONAPISource | undefined
): Promise<string[]> => {
  const queue = remote?.requestQueue;
  if (!queue) return [];
  // Before the persisted queue is reified it can report no tasks.
  await queue.reified;
  return queue.entries
    .map(queuedTaskId)
    .filter((id): id is string => id !== undefined);
};

/**
 * TT-7913 (R3): once the server confirms an ITF, the queued edits it was
 * built from were sent, so they leave the queue instead of replaying.
 * `taskIds` names them; without it the whole queue was sent and is cleared.
 * Edits queued after the export (not in `taskIds`) stay, in order, for the
 * caller to replay.
 * Never sends anything itself and never throws: a failure is reported and the
 * queue then replays on top of the ITF, which the import tolerates.
 */
export const clearQueuedEditsSentByItf = async (
  remote: JSONAPISource | undefined,
  taskIds?: readonly string[]
) => {
  const queue = remote?.requestQueue;
  if (!queue) return;
  const autoProcess = queue.autoProcess;
  try {
    await queue.reified;
    const sent = taskIds ? new Set(taskIds) : undefined;
    const keep = sent
      ? queue.entries.filter((t) => {
          const id = queuedTaskId(t);
          return id === undefined || !sent.has(id);
        })
      : [];
    if (keep.length === queue.length) return;
    // TaskQueue cannot remove a task from the middle; rebuild it. With
    // autoProcess off nothing is sent while the kept tasks go back in.
    queue.autoProcess = false;
    await queue.clear();
    for (const task of keep) {
      // push() settles when the task is eventually sent; a send failure is
      // handled by the remote-update-fail strategy, not here.
      queue.push(task).catch(() => undefined);
    }
    await queue.reified;
  } catch (error) {
    logError(
      Severity.error,
      bugsnagClient,
      error instanceof Error ? error : new Error(String(error))
    );
  } finally {
    queue.autoProcess = autoProcess;
  }
};
