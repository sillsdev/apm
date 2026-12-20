import type Memory from '@orbit/memory';
import { offlineIdOf } from './offlineIdCopy';
import { findRecord } from './tryFindRecord';

/** TT-7916: ids a mediafile's Local Media Blob may be under, in lookup order:
 * Orbit id, server id, and `offlineId` (TT-7907), since uploads re-key the
 * blob; avoids downloading a second copy. See docs/offline-sync.md. */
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
