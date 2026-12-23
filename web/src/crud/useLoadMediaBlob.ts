import type Memory from '@orbit/memory';
import { shallowEqual, useSelector } from 'react-redux';

import { useGlobal } from '../context/useGlobal';
import type { ISharedStrings } from '../model';
import { sharedSelector } from '../selector';
import { loadBlobAsync } from '../utils/loadBlob';
import { localMediaIdFromPath } from '../utils/localMediaPath';
import type { ErrorReporter } from '../utils/logErrorService';
import { findLocalMediaBlob } from './findLocalMediaBlob';
import { localMediaBlobIds } from './localMediaBlobIds';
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

/** Returns a method that loads a media file's audio by its server id. It
 * resolves undefined if there is no id, no url, or the login has expired. */
export const useLoadMediaBlob = () => {
  const [memory] = useGlobal('memory');
  const [reporter] = useGlobal('errorReporter');
  const fetchUrl = useFetchUrlNow();
  const ts: ISharedStrings = useSelector(sharedSelector, shallowEqual);

  return async (serverId: string | undefined): Promise<Blob | undefined> => {
    if (!serverId) return undefined;
    const url = await fetchUrl({ id: serverId, cancelled: () => false });
    // fetchUrl answers a 401 with this message, which is not a url.
    if (!url || url === ts.expiredToken) return undefined;
    return loadMediaUrlBlob(url, memory, reporter);
  };
};
