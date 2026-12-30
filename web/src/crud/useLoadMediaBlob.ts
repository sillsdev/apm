import type Memory from '@orbit/memory';
import type { RecordKeyMap } from '@orbit/records';

import { useGlobal } from '../context/useGlobal';
import { loadBlobAsync } from '../utils/loadBlob';
import { localMediaIdFromPath } from '../utils/localMediaPath';
import type { ErrorReporter } from '../utils/logErrorService';
import { findLocalMediaBlob } from './findLocalMediaBlob';
import { localMediaBlobIds } from './localMediaBlobIds';
import { remoteId } from './remoteId';
import { useFetchUrlNow } from './useFetchUrlNow';

/** The audio at a `fetchUrl` result. On web that may be a `local-media:` path,
 * which names a Local Media Blob rather than a url `loadBlobAsync` can read. */
export const loadMediaUrlBlob = async (
  url: string,
  memory: Memory | undefined,
  reporter: ErrorReporter
): Promise<Blob | undefined> => {
  const localId = localMediaIdFromPath(url);
  if (localId)
    return findLocalMediaBlob(localMediaBlobIds(memory, localId), reporter);
  return loadBlobAsync(url);
};

/** Returns a method that loads a media file's audio by its local id, or
 * resolves undefined if it isn't on the server. */
export const useLoadMediaBlob = () => {
  const [memory] = useGlobal('memory');
  const [reporter] = useGlobal('errorReporter');
  const fetchUrl = useFetchUrlNow();

  return async (mediaId: string | undefined): Promise<Blob | undefined> => {
    // The file url comes from the server, so it needs the server id.
    const serverId =
      mediaId && remoteId('mediafile', mediaId, memory.keyMap as RecordKeyMap);
    if (!serverId) return undefined;
    const url = await fetchUrl({ id: serverId, cancelled: () => false });
    return loadMediaUrlBlob(url, memory, reporter);
  };
};

export type LoadMediaBlob = ReturnType<typeof useLoadMediaBlob>;
