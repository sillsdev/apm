import {
  appendPendingMediaUpload,
  findPendingUploadIdForIdentity,
  markPendingUploadAudioSent,
  pendingUploadOfflineFields,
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
  let row: PendingUploadRecord | undefined;
  const queue = (patch: TakeQueuePatch): PendingUploadRecord =>
    (rowId ? updatePendingMediaUpload(rowId, patch) : undefined) ??
    appendPendingMediaUpload(patch);

  return {
    protect: async (localAbsolutePath) => {
      if (!localAbsolutePath) return undefined;
      row = queue({
        localAbsolutePath,
        fileSize: file.size,
        uploadType,
        record: snapshot(),
        ...(restore ? { restore } : {}),
        ...pendingUploadOfflineFields(rowId, file.size, Boolean(retryId)),
      });
      rowId = row.id;
      // TT-7909: the server hands back the row it made for this offline id.
      return row.offlineId;
    },
    audioSentTo: async () => row?.audioSentTo,
    markAudioSent: async (mediafileId) => {
      if (row && mediafileId !== undefined)
        markPendingUploadAudioSent(row.id, mediafileId);
    },
    succeeded: async () => {
      if (rowId) removePendingMediaUpload(rowId);
      // A Retry clears only its own row: a later take of the same name may
      // name the passage by its server id and was never sent (TT-7904).
      if (!retryId) removeMatchingPendingUploads(identity);
    },
    terminalFailure: async (patch) => queue(patch),
    savedOnDevice: () => undefined,
    release: () => undefined,
  };
};
