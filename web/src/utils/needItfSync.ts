import type JSONAPISource from '@orbit/jsonapi';
import type { Task } from '@orbit/core';
import { LocalKey } from './localUserKey';
import type { ItfSyncFile } from '../store/importexport/itfSyncExport';
import { forgetQueueItfArchive } from '../store/importexport/queueItfArchiveStore';
import {
  clearQueuedEditsSentByItf,
  holdRemoteQueueUntilReconnect,
} from './remoteQueueHold';

/** TT-7913: true after a manual switch to offline mode, which has no queue,
 *  so its edits go in the snapshot ITF. Cleared once one is confirmed or
 *  finds nothing to send. */
export const needSnapshotItf = () =>
  localStorage.getItem(LocalKey.needSnapshotItf) === 'true';

export const clearNeedSnapshotItf = () => {
  localStorage.removeItem(LocalKey.needSnapshotItf);
};

/** True when an online-linked user has been working offline and we should
 *  consider sending an ITF on the next online Electron start. */
export const needItfSync = () =>
  localStorage.getItem(LocalKey.needItfSync) === 'true' || needSnapshotItf();

export const markNeedItfSync = () => {
  localStorage.setItem(LocalKey.needItfSync, 'true');
};

/** A manual switch to (or back from) offline mode: the snapshot ITF is due. */
export const markOfflineModeItf = () => {
  markNeedItfSync();
  localStorage.setItem(LocalKey.needSnapshotItf, 'true');
};

/** Clears the lost-connection flag; a pending snapshot ITF stays due. */
export const clearNeedItfSync = () => {
  localStorage.removeItem(LocalKey.needItfSync);
};

/** Desktop: only after an offline session (TT-7911); the flag stays set
 *  until the ITF succeeds so a crash or failed send retries. Web keeps no
 *  flag: every reconnect asks the catch-up runner (TT-7913). */
export const shouldStartItfReconnect = ({
  isElectron,
  offline,
  needItf,
  webCatchUp = false,
}: {
  isElectron: boolean;
  offline: boolean;
  needItf: boolean;
  webCatchUp?: boolean;
}) => !offline && (isElectron ? needItf : webCatchUp);

/** Whether the startup ITF step runs, so the queue is held until it decides.
 *  Desktop goes by its flag; web keeps none (TT-7904), so every online web
 *  start asks and the backlog decides (webStartupItfSteps). */
export const mayRunStartupItf = ({
  isElectron,
  offline,
  needItf,
}: {
  isElectron: boolean;
  offline: boolean;
  needItf: boolean;
}) =>
  shouldStartItfReconnect({ isElectron, offline, needItf, webCatchUp: true });

/** A drop with queued edits is an offline session too. TT-7911 / TT-7904:
 *  hold the queue to the reconnect edge so no retry sends an edit the ITF
 *  will carry. Idempotent; called on every offline answer. */
export const markNeedItfSyncOnDisconnect = ({
  isElectron,
  offline,
  remote,
}: {
  isElectron: boolean;
  offline: boolean;
  remote: JSONAPISource | undefined;
}) => {
  if (offline) return;
  const queued = (remote?.requestQueue?.length ?? 0) > 0;
  if (!isElectron) {
    if (queued) holdRemoteQueueUntilReconnect(remote);
    return;
  }
  if (queued) markNeedItfSync();
  if (needItfSync()) holdRemoteQueueUntilReconnect(remote);
};

/** A queue ITF's carried tasks leave the queue (TT-7913, R3); resolves with
 * the tasks queued since its build, for requeueDeferredTasks after the pull
 * (B1). A snapshot ITF clears its flag. */
export const markItfImported = async (
  remote: JSONAPISource | undefined,
  file: Pick<ItfSyncFile, 'taskIds' | 'queuedIds'>
): Promise<Task[]> => {
  let deferred: Task[] = [];
  if (file.taskIds) {
    deferred = await clearQueuedEditsSentByItf(
      remote,
      file.taskIds,
      file.queuedIds
    );
    // Sent: the kept archive must not be sent again (queueItfArchiveStore).
    await forgetQueueItfArchive().catch(() => undefined);
  } else clearNeedSnapshotItf();
  clearNeedItfSync();
  return deferred;
};
