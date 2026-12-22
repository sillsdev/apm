import type Memory from '@orbit/memory';
import { RecordKeyMap } from '@orbit/records';

import { useGlobal } from '../context/useGlobal';
import { MediaFileD, PassageD } from '../model';
import { loadBlobAsync } from '../utils/loadBlob';
import { remoteId } from './remoteId';
import { findRecord, findRecords } from './tryFindRecord';
import { useFetchUrlNow } from './useFetchUrlNow';

/**
 * A media file's audioUrl without the signature after '?', which changes.
 */
export const audioUrlWithoutSignature = (media: MediaFileD | undefined) =>
  media?.attributes?.audioUrl?.split('?')[0] ?? null;

/** The media file of the passage's unversioned rendering, if it has one. */
export const unversionedRenderingMedia = (
  memory: Memory,
  passageId: string
) => {
  const passage = findRecord(memory, 'passage', passageId) as
    PassageD | undefined;
  const url = passage?.attributes?.unversionedRenderingUrl;
  if (!url) return undefined;
  return (findRecords(memory, 'mediafile') as MediaFileD[]).find(
    (m) => audioUrlWithoutSignature(m) === url
  );
};

/**
 * Returns a method that loads the audio of the passage's unversioned
 * rendering, or resolves undefined if it has none.
 */
export const useUnversionedRenderingBlob = (passageId: string) => {
  const [memory] = useGlobal('memory');
  const fetchUrl = useFetchUrlNow();

  return async (): Promise<Blob | undefined> => {
    const rendering = unversionedRenderingMedia(memory, passageId);
    // The file url comes from the server, so it needs the server id.
    const serverId =
      rendering &&
      remoteId('mediafile', rendering.id, memory.keyMap as RecordKeyMap);
    return loadBlobAsync(
      serverId ? await fetchUrl({ id: serverId, cancelled: () => false }) : ''
    );
  };
};
