import type { BaseModel } from '../model/baseModel';
import type { OfflineProject } from '../model/offlineProject';
import { isoToMillis } from './sanityCheck';

/**
 * True when a record changed after the newest sync of any offline project.
 * Nothing syncs while offline, so such a change was made offline.
 */
export const hasOfflineEdits = (
  offlineProjects: OfflineProject[],
  records: BaseModel[]
): boolean => {
  const syncTimes = offlineProjects
    .filter((p) => p.attributes?.offlineAvailable)
    .map((p) => isoToMillis(p.attributes.snapshotDate))
    .filter((millis) => millis > 0);
  if (syncTimes.length === 0) return false;
  const lastSync = Math.max(...syncTimes);
  return records.some(
    (r) => isoToMillis(r.attributes?.dateUpdated ?? '') > lastSync
  );
};
