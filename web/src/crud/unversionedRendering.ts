import type Memory from '@orbit/memory';

import { useGlobal } from '../context/useGlobal';
import { MediaFileD, PassageD } from '../model';
import { findRecord, findRecords } from './tryFindRecord';
import { useLoadMediaBlob } from './useLoadMediaBlob';

/**
 * A media file's audioUrl without the signature after '?', which changes.
 */
export const audioUrlWithoutSignature = (media: MediaFileD | undefined) =>
  media?.attributes?.audioUrl?.split('?')[0] ?? null;

/** The url of the passage's unversioned rendering, if it has one. */
export const unversionedRenderingUrl = (memory: Memory, passageId: string) => {
  const passage = findRecord(memory, 'passage', passageId) as
    PassageD | undefined;
  return passage?.attributes?.unversionedRenderingUrl;
};

/** The media file of the passage's unversioned rendering, if it has one. */
export const unversionedRenderingMedia = (
  memory: Memory,
  passageId: string
) => {
  const url = unversionedRenderingUrl(memory, passageId);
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
  const loadMediaBlob = useLoadMediaBlob();

  return () => loadMediaBlob(unversionedRenderingMedia(memory, passageId)?.id);
};
