/** Web Local Media Blob eviction (ADR 0017): free-space and project-switch
 * eviction remove only Cloud-backed blobs; Upload Pending needs an explicit,
 * user-confirmed discard (step 05). */

import {
  deleteLocalMediaBlob,
  listLocalMediaBlobsByProject,
} from './localMediaBlobStore';

/** Deletes every Cloud-backed Local Media Blob for `projectId`.
 * Returns how many rows were deleted. Never deletes Upload Pending. */
export const evictCloudBackedLocalMedia = async (
  projectId: string
): Promise<number> => {
  if (!projectId) return 0;
  const rows = await listLocalMediaBlobsByProject(projectId, 'cloudBacked');
  let deleted = 0;
  for (const row of rows) {
    if (await deleteLocalMediaBlob(row.key)) deleted += 1;
  }
  return deleted;
};

/** Frees `previousProjectId`'s Cloud-backed blobs after a switch away; same as
 * free-space, named apart for the ADR call site. */
export const evictLocalMediaForProjectSwitch = (
  previousProjectId: string
): Promise<number> => evictCloudBackedLocalMedia(previousProjectId);

/** Sum of Cloud-backed blob sizes for `projectId` (bytes that free-space would
 * reclaim). Does not delete anything. */
export const estimateCloudBackedLocalMediaBytes = async (
  projectId: string
): Promise<number> => {
  if (!projectId) return 0;
  const rows = await listLocalMediaBlobsByProject(projectId, 'cloudBacked');
  return rows.reduce((sum, row) => sum + row.size, 0);
};

/** Discards `projectId`'s Upload Pending blobs, only after a user-confirmed
 * data-loss warning (ADR 0017 / step 05); never from eviction. */
export const discardUploadPendingLocalMedia = async (
  projectId: string
): Promise<number> => {
  if (!projectId) return 0;
  const rows = await listLocalMediaBlobsByProject(projectId, 'uploadPending');
  let deleted = 0;
  for (const row of rows) {
    if (await deleteLocalMediaBlob(row.key)) deleted += 1;
  }
  return deleted;
};
