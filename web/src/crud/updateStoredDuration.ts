import type Memory from '@orbit/memory';
import type { MediaFileD } from '../model';
import { storedDuration } from '../utils/storedDuration';

/**
 * Store the played length of a mediafile when it differs from what the record
 * holds. The server leaves the duration unset for audio shorter than a second.
 * Resolves true when the record changed.
 */
export const updateStoredDuration = async (
  memory: Memory,
  mediafile: MediaFileD,
  seconds: number
): Promise<boolean> => {
  const duration = storedDuration(seconds);
  if (!duration) return false;
  if (duration === storedDuration(mediafile.attributes.duration ?? 0))
    return false;
  await memory.update((t) =>
    t.replaceAttribute(mediafile, 'duration', duration)
  );
  return true;
};
