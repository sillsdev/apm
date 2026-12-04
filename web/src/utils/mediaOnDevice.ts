import type Memory from '@orbit/memory';
import { isElectron } from '../../api-variable';
import type { IPlanMedia } from '../crud';
import { localMediaBlobIds } from '../crud/localMediaBlobIds';
import { dataPath, PathType } from './dataPath';
import { isLocalMediaMissing } from './isLocalMediaMissing';
import { hasStorageRoomFor } from './storageRoom';
import { logError } from './logErrorService';

type Reporter = Parameters<typeof logError>[1];

/**
 * Is this media on the device? Desktop: a file under dataPath. Web: a Local
 * Media Blob in IndexedDB. fileKey names the copy, so one file shared by
 * several plans is counted once.
 */
export const checkOnDevice = async (
  m: IPlanMedia,
  memory: Memory,
  errorReporter: Reporter
): Promise<{ fileKey: string; missing: boolean }> => {
  const mediaKey = m.media.id || m.media?.keys?.remoteId || '';
  if (!isElectron) {
    return {
      fileKey: mediaKey,
      missing: await isLocalMediaMissing(
        localMediaBlobIds(memory, m.media.id),
        errorReporter
      ),
    };
  }
  const local = { localname: '' };
  const path = await dataPath(
    m.media.attributes?.audioUrl ||
      m.media.attributes?.s3file ||
      m.media.attributes?.originalFile ||
      '',
    PathType.MEDIA,
    local
  );
  return {
    fileKey: local.localname || mediaKey,
    missing: path !== local.localname,
  };
};

/**
 * Is there room on the device to download this many bytes? Web offline prep
 * writes to IndexedDB, so it stops before filling the quota. Desktop does not
 * check.
 */
export const hasRoomToDownload = async (
  bytes: number,
  errorReporter: Reporter
): Promise<boolean> =>
  isElectron || (await hasStorageRoomFor(bytes, errorReporter));
