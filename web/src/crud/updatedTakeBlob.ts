import type Memory from '@orbit/memory';
import {
  deleteLocalMediaBlob,
  getLocalMediaBlob,
  putCloudBackedLocalMediaBlobIfAbsent,
  putLocalMediaBlob,
} from '../utils/localMediaBlobStore';
import { localMediaBlobIds } from './localMediaBlobIds';
import { resolveMediafileProject } from './mediafileProject';

/** Web: whether the take's audio still waits to upload from this device. A
 * failed PUT keeps the server row (TT-7907), so a pull can bring the take
 * into memory with a server id while its blob is Upload Pending; updating
 * that row in place would let a retry send the older audio over it. An
 * unreadable store counts as waiting: an extra version is safer than wrong
 * audio on the server. */
export const isTakeUploadPending = async (
  memory: Memory | undefined,
  mediaId: string
): Promise<boolean> => {
  try {
    const row = await getLocalMediaBlob(...localMediaBlobIds(memory, mediaId));
    return row?.status === 'uploadPending';
  } catch {
    return true;
  }
};

/** Web, after the take's audio was replaced on the server under the same id:
 * the device's copy becomes the audio sent, since playback prefers it to the
 * cloud. A take with no copy gets one if it is in the open project (ADR 0017).
 * An Upload Pending copy is left to its upload. If the write fails, the old
 * copy is removed so playback downloads the new audio; the error is thrown. */
export const storeUpdatedTake = async (
  memory: Memory | undefined,
  mediaId: string,
  audio: Blob,
  openProject: string
): Promise<void> => {
  const existing = await getLocalMediaBlob(
    ...localMediaBlobIds(memory, mediaId)
  );
  if (existing) {
    if (existing.status !== 'cloudBacked') return;
    try {
      await putLocalMediaBlob({
        ...(existing.mediafileId
          ? { mediafileId: existing.mediafileId }
          : { clientTempId: existing.key }),
        projectId: existing.projectId,
        status: 'cloudBacked',
        blob: audio,
      });
    } catch (err) {
      await deleteLocalMediaBlob(existing.key);
      throw err;
    }
    return;
  }
  const target = resolveMediafileProject(mediaId, memory);
  if (!target || target.projectId !== openProject) return;
  await putCloudBackedLocalMediaBlobIfAbsent({ ...target, blob: audio });
};
