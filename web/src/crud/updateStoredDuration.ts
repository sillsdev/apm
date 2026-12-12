import type Memory from '@orbit/memory';
import type { MediaFileD } from '../model';
import { storedDuration } from '../utils/storedDuration';
import { infoMsg } from '../utils/infoMsg';
import { logError, Severity } from '../utils/logErrorService';
import { toError } from '../utils/toError';

/**
 * Store the played length of a mediafile when it differs from what the record
 * holds. The server leaves the duration unset for audio shorter than a second.
 * Resolves true when the record changed. Callers fire and forget, so a failed
 * write is logged here rather than rejected.
 */
export const updateStoredDuration = async (
  memory: Memory,
  mediafile: MediaFileD,
  seconds: number,
  reporter: Parameters<typeof logError>[1]
): Promise<boolean> => {
  const duration = storedDuration(seconds);
  if (!duration) return false;
  if (duration === storedDuration(mediafile.attributes.duration ?? 0))
    return false;
  try {
    await memory.update((t) =>
      t.replaceAttribute(mediafile, 'duration', duration)
    );
    return true;
  } catch (error: unknown) {
    logError(
      Severity.error,
      reporter,
      infoMsg(toError(error), 'storing the mediafile duration failed')
    );
    return false;
  }
};
