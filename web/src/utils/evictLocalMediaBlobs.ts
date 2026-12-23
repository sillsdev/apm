/** Web Local Media Blob eviction (ADR 0017): free-space and project-switch
 * eviction remove only Cloud-backed blobs; Upload Pending needs an explicit,
 * user-confirmed discard (step 05). */

import {
  deleteLocalMediaBlob,
  deleteLocalMediaBlobIf,
  listLocalMediaBlobsByProject,
  listLocalMediaBlobsByStatus,
  type LocalMediaBlobRecord,
} from './localMediaBlobStore';

/** No mediafile id means no server row proves the take was sent (TT-7904
 * risk #8), so the row may be the only copy. */
const isEvictable = (row: LocalMediaBlobRecord): boolean =>
  row.status === 'cloudBacked' && Boolean(row.mediafileId);

const deleteRows = async (rows: LocalMediaBlobRecord[]): Promise<number> => {
  let deleted = 0;
  for (const row of rows) {
    if (await deleteLocalMediaBlob(row.key)) deleted += 1;
  }
  return deleted;
};

/** Re-checked in the delete's transaction: a row that became Upload Pending
 * since it was listed is kept. */
const evictRows = async (rows: LocalMediaBlobRecord[]): Promise<number> => {
  let deleted = 0;
  for (const row of rows) {
    if (await deleteLocalMediaBlobIf(row.key, isEvictable)) deleted += 1;
  }
  return deleted;
};

/** Deletes every Cloud-backed Local Media Blob for `projectId`.
 * Returns how many rows were deleted. Never deletes Upload Pending. */
export const evictCloudBackedLocalMedia = async (
  projectId: string
): Promise<number> => {
  if (!projectId) return 0;
  const rows = await listLocalMediaBlobsByProject(projectId, 'cloudBacked');
  return evictRows(rows.filter(isEvictable));
};

/** Project-switch eviction: Cloud-backed blobs of every project but the open
 * one, so a switch through the home screen also frees copies left by an
 * earlier session. Never deletes Upload Pending. */
export const evictCloudBackedLocalMediaExcept = async (
  openProjectId: string
): Promise<number> => {
  if (!openProjectId) return 0;
  const rows = await listLocalMediaBlobsByStatus('cloudBacked');
  return evictRows(
    rows.filter((row) => row.projectId !== openProjectId && isEvictable(row))
  );
};

/** Sum of Cloud-backed blob sizes for `projectId` (bytes that free-space would
 * reclaim). Does not delete anything. */
export const estimateCloudBackedLocalMediaBytes = async (
  projectId: string
): Promise<number> => {
  if (!projectId) return 0;
  const rows = await listLocalMediaBlobsByProject(projectId, 'cloudBacked');
  return rows.filter(isEvictable).reduce((sum, row) => sum + row.size, 0);
};

/** Discards `projectId`'s Upload Pending blobs, only after a user-confirmed
 * data-loss warning (ADR 0017 / step 05); never from eviction. */
export const discardUploadPendingLocalMedia = async (
  projectId: string
): Promise<number> => {
  if (!projectId) return 0;
  const rows = await listLocalMediaBlobsByProject(projectId, 'uploadPending');
  return deleteRows(rows);
};
