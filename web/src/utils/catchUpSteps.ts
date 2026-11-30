import type { Task } from '@orbit/core';
import type JSONAPISource from '@orbit/jsonapi';
import type { RecordIdentity } from '@orbit/records';
import bugsnagClient from '../auth/bugsnagClient';
import {
  addedRecordKeys,
  dropCarriedOps,
  itfRecordKeys,
  splitQueueForCatchUp,
  type RecordResolver,
} from './catchUpQueue';
import { isCatchUpBacklog } from './catchUpThreshold';
import { rebuildRemoteQueue } from './itfQueue';
import logError, { Severity } from './logErrorService';

/**
 * TT-7913 (ADR 0018, Q8/Q15): the catch-up queue steps, shared by web and
 * desktop and run by the reconnect ITF runner (itfReconnect) while it holds
 * the remote queue:
 *
 * 1. prepareQueue (web only): park every edit the ITF could carry and every
 *    held-back edit (one pointing at a record only this device has); replay
 *    the rest.
 * 2. The runner builds and sends the ITF.
 * 3. settleQueue: drop what the ITF carried (queued or parked), park the
 *    held-back edits still queued (desktop has queued everything until now),
 *    pull data changes so device-only records get their server copies
 *    (offline-id), mark the ITF's Upload Pending takes Cloud-backed (web),
 *    then queue the parked edits with their references rewritten. One still
 *    unresolved stays parked and is logged.
 *
 * restoreQueue, when no ITF went, puts parked edits back in the queue,
 * except those still pointing at a device-only record.
 *
 * A desktop start with an ITF to send parks the same way
 * (parkHeldBackForStartup); ImportTab resumes them after its import.
 *
 * Parked edits are kept in the remote queue's bucket (IndexedDB), so a closed
 * tab or crash mid-run loses nothing: the next start queues them again
 * (resumeParkedTasks).
 */
export interface CatchUpStepsDeps {
  /** A resolver over the current memory (a new one after each pull). */
  getResolver: () => RecordResolver;
  countUploadPending: () => Promise<number>;
  /** Data-changes pull (forceDataChanges). */
  pull: () => Promise<void>;
  /** Marks these Upload Pending blobs Cloud-backed (the import holds them). */
  settleUploadPending: (keys: string[]) => Promise<void>;
  /** The import's change report (ImportTab, Q11). */
  showReport: (report: string | undefined) => void;
}

/** The ITF that was sent, as far as the queue steps need it. */
export interface SentItf {
  records: RecordIdentity[];
  uploadPendingKeys?: string[];
}

type RemoteQueue = JSONAPISource['requestQueue'];

const PARKED_KEY = 'catch-up-parked';
/** Used only when the queue has no bucket (it is then not persisted either). */
let unpersisted: Task[] = [];

const isTask = (value: unknown): value is Task =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Task).type === 'string';

const loadParked = async (queue: RemoteQueue): Promise<Task[]> => {
  if (!queue.bucket) return unpersisted;
  const stored = await queue.bucket.getItem(PARKED_KEY);
  if (stored === undefined || stored === null) return [];
  if (Array.isArray(stored) && stored.every(isTask)) return stored;
  logError(
    Severity.error,
    bugsnagClient,
    'catch-up: stored parked edits are malformed; ignored'
  );
  return [];
};

const saveParked = async (queue: RemoteQueue, tasks: Task[]) => {
  if (!queue.bucket) {
    unpersisted = tasks;
  } else if (tasks.length > 0) {
    await queue.bucket.setItem(PARKED_KEY, tasks);
  } else {
    await queue.bucket.removeItem(PARKED_KEY);
  }
};

const taskId = (task: Task): string | undefined => {
  const id = (task.data as { id?: unknown } | undefined)?.id;
  return typeof id === 'string' ? id : undefined;
};

const toError = (value: unknown) =>
  value instanceof Error ? value : new Error(JSON.stringify(value));

/** Tasks not already in the queue (a crash can leave one in both). */
const notQueued = (queue: RemoteQueue, tasks: Task[]) => {
  const ids = new Set(queue.entries.map(taskId).filter(Boolean));
  return tasks.filter((t) => !ids.has(taskId(t)));
};

class CatchUpCancelled extends Error {
  constructor() {
    super('catch-up cancelled');
    this.name = 'AbortError';
  }
}

/**
 * Processes the held queue until `tasks` are all sent. Rejects on the first
 * failure (the remote-update-fail strategy has already handled it) or when
 * cancelled. A task the strategy skips is not a failure: processing resumes.
 */
const sendTasks = (queue: RemoteQueue, tasks: Task[], signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const pending = new Set(tasks);
    let done = false;
    const finish = (error?: unknown) => {
      if (done) return;
      done = true;
      queue.off('change', check);
      queue.off('complete', check);
      queue.off('fail', onFail);
      signal.removeEventListener('abort', onAbort);
      if (error === undefined) resolve();
      else reject(toError(error));
    };
    const kick = () => {
      // A failure is reported through the 'fail' event below.
      queue.process().catch(() => undefined);
    };
    function check() {
      if (!queue.entries.some((t) => pending.has(t))) finish();
      else if (!queue.processing && !queue.error) kick();
    }
    function onFail(_task: unknown, error: unknown) {
      finish(error ?? new Error('queued edit failed'));
    }
    function onAbort() {
      finish(new CatchUpCancelled());
    }
    if (signal.aborted) return finish(new CatchUpCancelled());
    if (!queue.entries.some((t) => pending.has(t))) return finish();
    queue.on('change', check);
    queue.on('complete', check);
    queue.on('fail', onFail);
    signal.addEventListener('abort', onAbort);
    kick();
  });

/**
 * Queues the parked edits whose records the server now has (or a task queued
 * ahead creates), rewritten to those records; keeps and logs the rest.
 */
const resumeParked = async (
  queue: RemoteQueue,
  resolver: RecordResolver,
  severity: Severity
) => {
  await queue.reified;
  const parked = notQueued(queue, await loadParked(queue));
  if (parked.length === 0) {
    await saveParked(queue, []);
    return;
  }
  const { ready, parked: still } = splitQueueForCatchUp(parked, resolver, {
    parkItfOps: false,
    addedAhead: addedRecordKeys(queue.entries),
  });
  for (const task of ready) {
    // Settles when sent; a send failure is the update-fail strategy's.
    queue.push(task).catch(() => undefined);
  }
  await saveParked(queue, still);
  if (still.length > 0) {
    logError(
      severity,
      bugsnagClient,
      `catch-up: ${still.length} queued edit(s) kept on this device until ` +
        `the records they point at reach the server: ${still.map(taskId).join(', ')}`
    );
  }
};

const sameTasks = (a: readonly Task[], b: readonly Task[]) =>
  a.length === b.length && a.every((t, i) => t === b[i]);

/**
 * After an ITF (confirmed, or about to be sent at a desktop start): drops
 * every operation it carries, from the queue and from the parked edits, and
 * parks the queued edits that point at a record only this device has (the
 * ITF creates it; the pull brings its server copy). The rest stay queued.
 */
const parkAfterItf = async (
  queue: RemoteQueue,
  records: readonly RecordIdentity[],
  resolver: RecordResolver
) => {
  await queue.reified;
  const carried = itfRecordKeys(records);
  const entries = [...queue.entries];
  const stored = dropCarriedOps(
    notQueued(queue, await loadParked(queue)),
    carried
  );
  const { ready, parked } = splitQueueForCatchUp(
    dropCarriedOps(entries, carried),
    resolver,
    { parkItfOps: false }
  );
  // Parked edits from earlier came before what is queued now.
  await saveParked(queue, [...stored, ...parked]);
  if (sameTasks(ready, entries)) return;
  // An edit made meanwhile is kept, after the others.
  const added = queue.entries.filter((t) => !entries.includes(t));
  await rebuildRemoteQueue(queue, [...ready, ...added]);
};

/** Reports a failed step without stopping the ones after it. */
const step = async (work: () => Promise<void>) => {
  try {
    await work();
  } catch (err: unknown) {
    logError(Severity.error, bugsnagClient, toError(err));
  }
};

export function createCatchUpSteps(deps: CatchUpStepsDeps) {
  return {
    /** Q7: queued edits (and parked ones) plus Upload Pending takes ≥ N. */
    checkDue: async (remote: JSONAPISource | undefined) => {
      const queue = remote?.requestQueue;
      if (!queue) return false;
      await queue.reified;
      const parked = await loadParked(queue);
      const takes = await deps.countUploadPending();
      return isCatchUpBacklog(queue.length + parked.length + takes);
    },

    prepareQueue: async (
      remote: JSONAPISource | undefined,
      signal: AbortSignal
    ) => {
      const queue = remote?.requestQueue;
      if (!queue) return;
      await queue.reified;
      const queued = [...queue.entries];
      // Edits parked by an earlier run that never finished came before these.
      const tasks = [...notQueued(queue, await loadParked(queue)), ...queued];
      const { ready, parked } = splitQueueForCatchUp(
        tasks,
        deps.getResolver(),
        { parkItfOps: true }
      );
      // Saved before the queue loses them, so a crash in between loses nothing.
      await saveParked(queue, parked);
      // Rebuilding rejects every queued task's pending result, so only when
      // the queue really changes.
      if (!sameTasks(ready, tasks)) {
        // An edit made meanwhile is kept, after the ones being replayed.
        const added = queue.entries.filter((t) => !queued.includes(t));
        await rebuildRemoteQueue(queue, [...ready, ...added]);
      }
      await sendTasks(queue, ready, signal);
    },

    settleQueue: async (
      remote: JSONAPISource | undefined,
      file: SentItf,
      report: string | undefined
    ) => {
      const queue = remote?.requestQueue;
      if (queue) await parkAfterItf(queue, file.records, deps.getResolver());
      await step(deps.pull);
      await step(() => deps.settleUploadPending(file.uploadPendingKeys ?? []));
      if (queue) {
        const resolver = deps.getResolver();
        await step(() => resumeParked(queue, resolver, Severity.error));
      }
      deps.showReport(report);
    },

    restoreQueue: async (remote: JSONAPISource | undefined) => {
      const queue = remote?.requestQueue;
      if (!queue) return;
      await resumeParked(queue, deps.getResolver(), Severity.info);
    },
  };
}

export type CatchUpSteps = ReturnType<typeof createCatchUpSteps>;

/**
 * Start (web and desktop), and after a desktop startup ITF is imported:
 * parked edits go back in the queue, unless they still point at a device-only record.
 * Never throws: a failure is reported and the edits stay parked.
 */
export const resumeParkedTasks = async (
  remote: JSONAPISource | undefined,
  resolver: RecordResolver
) => {
  const queue = remote?.requestQueue;
  if (!queue) return;
  await step(() => resumeParked(queue, resolver, Severity.info));
};

/**
 * Desktop start with an ITF to send (Sources, before the queue replays):
 * the ITF goes later, from ImportTab, so the edits it carries are dropped
 * now and the held-back ones parked until its import and pull are done
 * (ImportTab then calls resumeParkedTasks). Never throws: a failure is
 * reported, and the queue is left as it was if the parked edits could not
 * be saved.
 */
export const parkHeldBackForStartup = async (
  remote: JSONAPISource | undefined,
  records: readonly RecordIdentity[],
  resolver: RecordResolver
) => {
  const queue = remote?.requestQueue;
  if (!queue) return;
  await step(() => parkAfterItf(queue, records, resolver));
};
