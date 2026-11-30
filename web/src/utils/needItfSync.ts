import type JSONAPISource from '@orbit/jsonapi';
import { LocalKey } from './localUserKey';
import type { RecordIdentity } from '@orbit/records';
import { holdRemoteQueueUntilReconnect } from './itfQueue';
import type { RecordResolver } from './catchUpQueue';
import { parkHeldBackForStartup } from './catchUpSteps';

/** True when an online-linked user has been working offline and we should
 *  consider sending an ITF on the next online Electron start. */
export const needItfSync = () =>
  localStorage.getItem(LocalKey.needItfSync) === 'true';

export const markNeedItfSync = () => {
  localStorage.setItem(LocalKey.needItfSync, 'true');
};

export const clearNeedItfSync = () => {
  localStorage.removeItem(LocalKey.needItfSync);
};

/** ITF goes to the server only after an offline session, and only on Electron
 *  coming back online: at an online start, or when a running session gets
 *  its connection back (TT-7911). Callers still skip the upload when the export finds
 *  no records changed since snapshotDate. The flag stays set until that upload
 *  succeeds (or the export finds nothing) so a crash or failed send retries.
 *  TT-7913: web keeps no flag. With a catch-up runner registered
 *  (`webCatchUp`) every web reconnect asks that runner, which sends an ITF
 *  only for a backlog of N or more. */
export const shouldRunItfSync = ({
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

/** A dropped network with queued edits is an offline session too, not only a
 *  manual switch to offline mode. Mark it so the next online start sends an
 *  ITF instead of relying on the persisted queue alone.
 *  TT-7911: once an ITF is due, hold the queue until the reconnect edge so no
 *  retry sends an edit the ITF will carry (startItfOnReconnect releases it). */
export const markNeedItfSyncOnDisconnect = ({
  isElectron,
  offline,
  remote,
}: {
  isElectron: boolean;
  offline: boolean;
  remote: JSONAPISource | undefined;
}) => {
  if (!isElectron || offline) return;
  if ((remote?.requestQueue?.length ?? 0) > 0) markNeedItfSync();
  if (needItfSync()) holdRemoteQueueUntilReconnect(remote);
};

/** Decide what happens to the persisted remote queue at an online start.
 *  - An ITF is about to be sent: drop the queued edits it carries so they are
 *    not also replayed on top of the import, and keep the rest (TT-7911: a
 *    team rename or a delete is not in the ITF; clearing everything lost it).
 *    TT-7913: an edit pointing at a record only the ITF creates is parked
 *    until ImportTab has imported the ITF and pulled its server copy.
 *  - Otherwise leave every task in place for `orbitReset` to replay. */
export const prepareRemoteQueueForStartup = async (
  remote: JSONAPISource | undefined,
  itfRecords: readonly RecordIdentity[] | undefined,
  resolver: RecordResolver
) => {
  if (!itfRecords) return;
  await parkHeldBackForStartup(remote, itfRecords, resolver);
};
