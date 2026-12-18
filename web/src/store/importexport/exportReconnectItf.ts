import type IndexedDBSource from '@orbit/indexeddb';
import type JSONAPISource from '@orbit/jsonapi';
import type Memory from '@orbit/memory';
import type { RecordKeyMap } from '@orbit/records';
import { isLocalOnlyMediafile } from '../../crud/localOnlyMedia';
import { getLocalMediaBlob } from '../../utils/localMediaBlobStore';
import { localMediaIdFromPath } from '../../utils/localMediaPath';
import { isElectron } from '../../../api-variable';
import bugsnagClient from '../../auth/bugsnagClient';
import logError, { Severity } from '../../utils/logErrorService';
import type { OfflineProject, Plan, VProject } from '../../model';
import { isCatchUpBacklog } from '../../utils/catchUpThreshold';
import { clearNeedItfSync } from '../../utils/needItfSync';
import { exportItfSync, type ItfSyncFile } from './itfSyncExport';
import { buildQueueItf, type QueueItfArchives } from './buildQueueItf';
import {
  forgetQueueItfArchive,
  loadQueueItfArchive,
  saveQueueItfArchive,
} from './queueItfArchiveStore';

export interface ExportReconnectItfArgs {
  /** The remote whose queued edits the ITF sends. */
  remote: JSONAPISource | undefined;
  memory: Memory;
  backup: IndexedDBSource | undefined;
  getOfflineProject: (plan: Plan | VProject | string) => OfflineProject;
  errorReporter: typeof bugsnagClient;
  /**
   * The server reports a conflict for a row it changed after this. Defaults
   * to the last data-changes time when the ITF is built.
   */
  sourceDate?: string;
}

/** Tasks in the remote queue, once the persisted queue is read. */
export const queuedTaskCount = async (remote: JSONAPISource | undefined) => {
  const queue = remote?.requestQueue;
  if (!queue) return 0;
  await queue.reified;
  return queue.length;
};

/**
 * Local-only takes the queue-built ITF carries: each local-only mediafile
 * whose audio is on this device (buildQueueItf's addLocalTakes). They never
 * enter the remote queue, so they count towards the backlog separately.
 */
export const localTakeCount = async (
  memory: Pick<Memory, 'cache'> & { keyMap?: RecordKeyMap }
) => {
  let count = 0;
  for (const mf of memory.cache.getRecordsSync('mediafile')) {
    if (!isLocalOnlyMediafile(memory, mf.id)) continue;
    const audioUrl = (mf.attributes as { audioUrl?: unknown } | undefined)
      ?.audioUrl;
    const key =
      typeof audioUrl === 'string' ? localMediaIdFromPath(audioUrl) : undefined;
    if (key && (await getLocalMediaBlob(key))) count += 1;
  }
  return count;
};

/**
 * Q7 / R2: the backlog a catch-up ITF would carry, web and desktop: queued
 * tasks plus local-only takes. Below CATCH_UP_THRESHOLD the queue replays per
 * item instead.
 */
export const catchUpBacklog = async (
  remote: JSONAPISource | undefined,
  memory: Pick<Memory, 'cache'> & { keyMap?: RecordKeyMap }
) => (await queuedTaskCount(remote)) + (await localTakeCount(memory));

/**
 * TT-7913 (R2): whether a desktop reconnect sends an ITF. Queued edits go in
 * a queue-built ITF only for a backlog of N or more; below that they replay
 * per item, so the lost-connection flag is cleared (a pending offline-mode
 * snapshot stays due). An empty queue means the snapshot (offline mode, or a
 * flag from an older version), which is always sent.
 */
export const desktopItfDue = async (
  remote: JSONAPISource | undefined,
  memory: Pick<Memory, 'cache'> & { keyMap?: RecordKeyMap }
) => {
  const queued = await queuedTaskCount(remote);
  if (queued === 0) return true;
  if (isCatchUpBacklog(queued + (await localTakeCount(memory)))) return true;
  clearNeedItfSync();
  return false;
};

/**
 * The catch-up archive is kept in IndexedDB, so a retry of an unchanged
 * backlog, in this session or after a restart, sends the same file and its
 * multipart upload resumes (TT-7910) instead of starting over.
 */
const keptArchives: QueueItfArchives = {
  load: loadQueueItfArchive,
  save: saveQueueItfArchive,
};

/** Drops the kept catch-up archive. Never throws: losing it costs a rebuild. */
export const forgetKeptQueueItf = async () => {
  try {
    await forgetQueueItfArchive();
  } catch (err: unknown) {
    // The next build replaces it, or it lingers until then; nothing to undo.
    logError(
      Severity.info,
      bugsnagClient,
      `queue ITF archive forget failed: ${String(err)}`
    );
  }
};

/**
 * TT-7913 (R1): the queue-built ITF (TT-7912). Resolves undefined when the
 * queue holds nothing the import can apply; on desktop the flag is then
 * cleared, as an empty snapshot export does, and the queue replays per item.
 */
export const queueItf = async ({
  remote,
  memory,
  sourceDate,
}: Pick<ExportReconnectItfArgs, 'remote' | 'memory' | 'sourceDate'>): Promise<
  ItfSyncFile | undefined
> => {
  const itf = await buildQueueItf({
    memory,
    remote,
    sourceDate,
    archives: keptArchives,
  });
  if (!itf) {
    if (isElectron) clearNeedItfSync();
    // Nothing left to send: a kept archive is for a backlog that is gone.
    await forgetKeptQueueItf();
  }
  return itf;
};

/** Desktop offline mode: records changed since the snapshot (exportItfSync). */
export const snapshotItf = ({
  memory,
  backup,
  getOfflineProject,
  errorReporter,
}: ExportReconnectItfArgs) =>
  exportItfSync({ memory, backup, getOfflineProject, errorReporter });

/**
 * TT-7911/TT-7913: the ITF the reconnect runner sends, web and desktop.
 * Resolves undefined when there is nothing to send.
 *
 * - Web, or desktop with queued edits (an online session that lost its
 *   connection): the ITF is built from the queued Orbit operations, plus the
 *   web's local-only takes.
 * - Desktop with an empty queue: a manual offline-mode session queues
 *   nothing, so its edits go in the snapshot export. A snapshot still due
 *   while edits are queued waits for the next online start, which sends
 *   both (Sources, sendStartupQueueItf).
 */
export async function exportReconnectItf(
  args: ExportReconnectItfArgs
): Promise<ItfSyncFile | undefined> {
  if (!isElectron) return queueItf(args);
  return (await queuedTaskCount(args.remote)) > 0
    ? queueItf(args)
    : snapshotItf(args);
}
