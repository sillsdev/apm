import type Memory from '@orbit/memory';
import { RecordKeyMap } from '@orbit/records';

import { Replacement } from '../model/replacement';
import { loadBlobAsync } from '../utils/loadBlob';
import { related } from './related';
import { remoteId } from './remoteId';
import { findRecord, findRecords } from './tryFindRecord';
import { IFetchNowProps } from './useFetchUrlNow';

/**
 * The passage's replacement records that don't belong to a version, excluding preserved replacements.
 */
export const unversionedReplacementRecords = (
  memory: Memory,
  passageId: string
) =>
  findRecords(memory, 'mediareplacement').filter(
    (r) =>
      related(r, 'passage') === passageId &&
      !related(r, 'outputMediafile') &&
      r.attributes?.selectionStart != null
  );

/** The passage's unversioned replacements whose audio could be loaded. */
export const unversionedReplacements = async (
  memory: Memory,
  passageId: string,
  fetchUrl: (props: IFetchNowProps) => Promise<string>
): Promise<Replacement[]> => {
  const replacements = await Promise.all(
    unversionedReplacementRecords(memory, passageId).map(async (r) => {
      const mediaId = related(r, 'replacementMediafile') as string;
      const media = findRecord(memory, 'mediafile', mediaId);
      // The file url comes from the server, so it needs the server id.
      const serverId = remoteId(
        'mediafile',
        mediaId,
        memory.keyMap as RecordKeyMap
      );
      const audio = await loadBlobAsync(
        serverId ? await fetchUrl({ id: serverId, cancelled: () => false }) : ''
      );
      if (!audio) return undefined;
      return {
        id: r.id,
        title: media?.attributes?.topic ?? '',
        note: media?.attributes?.note ?? '',
        name: media?.attributes?.performedBy ?? '',
        selection: {
          start: r.attributes.selectionStart,
          end: r.attributes.selectionEnd,
        },
        audio,
        versionId: null,
      };
    })
  );
  return replacements.filter((r) => r !== undefined);
};
