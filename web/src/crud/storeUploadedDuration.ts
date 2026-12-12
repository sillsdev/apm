import type Memory from '@orbit/memory';
import type { RecordKeyMap } from '@orbit/records';
import { readAudioDuration } from '../utils/readAudioDuration';
import type { logError } from '../utils/logErrorService';
import { remoteIdGuid } from './remoteId';
import { findRecord } from './tryFindRecord';
import { updateStoredDuration } from './updateStoredDuration';

/**
 * Give an uploaded mediafile the length of the file it came from. The server
 * leaves it unset under a second and offline creation stores 0 (TT-6545).
 */
export const storeUploadedDuration = async (
  memory: Memory,
  mediaId: string,
  file: File,
  reporter: Parameters<typeof logError>[1]
): Promise<void> => {
  if (!file.type.startsWith('audio/')) return;
  const id =
    remoteIdGuid('mediafile', mediaId, memory.keyMap as RecordKeyMap) ||
    mediaId;
  const mediaFile = findRecord(memory, 'mediafile', id);
  if (!mediaFile) return;
  const seconds = await readAudioDuration(file);
  await updateStoredDuration(memory, mediaFile, seconds, reporter);
};
