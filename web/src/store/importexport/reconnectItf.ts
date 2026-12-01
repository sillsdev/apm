import type IndexedDBSource from '@orbit/indexeddb';
import type JSONAPISource from '@orbit/jsonapi';
import type Memory from '@orbit/memory';
import { isElectron } from '../../../api-variable';
import type bugsnagClient from '../../auth/bugsnagClient';
import type { OfflineProject, Plan, VProject } from '../../model';
import { clearNeedItfSync } from '../../utils/needItfSync';
import { exportItfSync, type ItfSyncFile } from './itfSyncExport';
import { buildQueueItf } from './queueItf';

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
  const itf = await buildQueueItf({ memory, remote, sourceDate });
  if (!itf && isElectron) clearNeedItfSync();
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
