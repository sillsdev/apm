import type { BaseModel } from '../model/baseModel';
import type { OfflineProject } from '../model/offlineProject';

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
    .map((p) => Date.parse(p.attributes.snapshotDate))
    .filter(Number.isFinite);
  if (syncTimes.length === 0) return false;
  const lastSync = Math.max(...syncTimes);
  return records.some((r) => Date.parse(r.attributes?.dateUpdated) > lastSync);
};
