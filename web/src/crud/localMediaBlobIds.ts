import type Memory from '@orbit/memory';
import { offlineIdOf } from './offlineIdCopy';
import { findRecord } from './tryFindRecord';

/**
 * Ids the Local Media Blob of Orbit mediafile `id` may be stored under, in
 * lookup order (TT-7916). A downloaded blob is keyed by the Orbit id. A blob
 * this device uploaded is re-keyed to the server id when the cloud confirms
 * it (`settleUploadPending`), and keeps its Upload Pending key as
 * clientTempId. The record that plays it has neither as its id: an online
 * upload's record gets a new Orbit id, and a drained take's local-only record
 * is replaced by the pulled server row, which names the key only as
 * `offlineId` (TT-7907). Looking up all three finds the blob already on this
 * device instead of downloading a second copy.
 */
export const localMediaBlobIds = (
  memory: Memory | undefined,
  id: string
): string[] => {
  if (!id) return [];
  const record = memory ? findRecord(memory, 'mediafile', id) : undefined;
  const remoteId =
    memory?.keyMap?.idToKey('mediafile', 'remoteId', id) ??
    record?.keys?.remoteId;
  const ids = [id, remoteId, offlineIdOf(record)].filter(
    (alias): alias is string => Boolean(alias)
  );
  return [...new Set(ids)];
};
