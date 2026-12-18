import type JSONAPISource from '@orbit/jsonapi';
import type { Task } from '@orbit/core';
import { LocalKey } from './localUserKey';
import type { ItfSyncFile } from '../store/importexport/itfSyncExport';
import { forgetQueueItfArchive } from '../store/importexport/queueItfArchiveStore';
import {
  clearQueuedEditsSentByItf,
  holdRemoteQueueUntilReconnect,
} from './remoteQueueHold';

/**
 * TT-7913: true after a manual switch to offline mode. That session has no
 * remote queue, so its edits go in the snapshot ITF (exportItfSync). A
 * session that only lost its connection queues its edits and sends the
 * queue-built ITF instead. Cleared once a snapshot ITF is confirmed or finds
 * nothing to send.
 */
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

/** Whether to start the ITF reconnect run (the run that may send an ITF), at an
 *  online start or on reconnect. Desktop sends an ITF only after an offline
 *  session, and only coming back online: at an online start, or when a running session gets
 *  its connection back (TT-7911). Callers still skip the upload when the export finds
 *  no records changed since snapshotDate. The flag stays set until that upload
 *  succeeds (or the export finds nothing) so a crash or failed send retries.
 *  TT-7913: web keeps no flag. With a catch-up runner registered
 *  (`webCatchUp`) every web reconnect asks that runner, which takes the
 *  Catch-up path only for a backlog of N or more. */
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

/** At an online start (Sources): whether the startup ITF step runs, so the
 *  remote queue is held until it has decided. Desktop goes by its flag. Web
 *  keeps none (TT-7904): every online web start asks, and the backlog decides
 *  (webStartupItfSteps), as a web reconnect does. */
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

/** A dropped network with queued edits is an offline session too, not only a
 *  manual switch to offline mode. Mark it so the next online start sends an
 *  ITF instead of relying on the persisted queue alone.
 *  TT-7911: once an ITF is due, hold the queue until the reconnect edge so no
 *  retry sends an edit the ITF will carry (startItfOnReconnect releases it).
 *  TT-7904: web keeps no flag, but any web reconnect may take the catch-up
 *  path, so queued edits are held to the reconnect edge there too.
 *  Called on every offline answer, so an edit queued after the drop was
 *  noticed counts too; calling it again changes nothing. */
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

/**
 * After the server confirms an ITF import. A queue-built ITF names the queued
 * tasks it carries: they leave the queue (TT-7913, R3) and any it could not
 * carry replay per item. A snapshot ITF names none: it sent the offline-mode
 * edits, so that flag is cleared and the queue is left alone.
 */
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
