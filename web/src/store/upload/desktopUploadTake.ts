import {
  appendPendingMediaUpload,
  findPendingUploadIdForIdentity,
  type PendingUploadMediaRecord,
  type PendingUploadRecord,
  removeMatchingPendingUploads,
  removePendingMediaUpload,
  updatePendingMediaUpload,
} from './pendingMediaUploads';
import type { TakeQueuePatch, UploadTake, UploadTakeArgs } from './uploadTake';

/** Desktop: the take is a Pending Uploads row, written before the cloud attempt. */
export const desktopTake = ({
  file,
  uploadType,
  snapshot,
  identity,
  restore,
  retryId,
  queueForRetry,
}: UploadTakeArgs): UploadTake => {
  // TT-7365: a re-clicked Save reuses the row already staged for this take.
  let rowId = queueForRetry
    ? (retryId ??
      findPendingUploadIdForIdentity(snapshot() as PendingUploadMediaRecord))
    : undefined;
  const queue = (patch: TakeQueuePatch): PendingUploadRecord =>
    (rowId ? updatePendingMediaUpload(rowId, patch) : undefined) ??
    appendPendingMediaUpload(patch);

  return {
    protect: async (localAbsolutePath) => {
      if (!localAbsolutePath) return undefined;
      const row = queue({
        localAbsolutePath,
        fileSize: file.size,
        uploadType,
        record: snapshot(),
        ...(restore ? { restore } : {}),
      });
      rowId = row.id;
      return undefined;
    },
    audioSentTo: async () => undefined,
    markAudioSent: async () => undefined,
    succeeded: async () => {
      if (rowId) removePendingMediaUpload(rowId);
      removeMatchingPendingUploads(identity);
    },
    terminalFailure: async (patch) => queue(patch),
    savedOnDevice: () => undefined,
    release: () => undefined,
  };
};
