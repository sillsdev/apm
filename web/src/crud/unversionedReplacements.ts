import type Memory from '@orbit/memory';
import { RecordKeyMap } from '@orbit/records';

import { Replacement } from '../model/replacement';
import { related } from './related';
import { remoteId } from './remoteId';
import { findRecord, findRecords } from './tryFindRecord';

/**
 * The passage's replacement records that don't belong to a version, excluding preserved replacements.
 */
export const unversionedReplacementRecords = (
  memory: Memory,
  passageId: string,
  replacements = findRecords(memory, 'mediareplacement')
) =>
  replacements.filter(
    (r) =>
      related(r, 'passage') === passageId &&
      !related(r, 'outputMediafile') &&
      r.attributes?.selectionStart != null
  );

/** The passage's unversioned replacements whose audio could be loaded. */
export const unversionedReplacements = async (
  memory: Memory,
  passageId: string,
  loadMediaBlob: (serverId: string | undefined) => Promise<Blob | undefined>
): Promise<Replacement[]> => {
  const replacements = await Promise.all(
    unversionedReplacementRecords(memory, passageId).map(async (r) => {
      const { selectionStart: start, selectionEnd: end } = r.attributes;
      if (start == null || end == null) return undefined;
      const mediaId = related(r, 'replacementMediafile') as string;
      const media = findRecord(memory, 'mediafile', mediaId);
      // The file url comes from the server, so it needs the server id.
      const serverId = remoteId(
        'mediafile',
        mediaId,
        memory.keyMap as RecordKeyMap
      );
      const audio = await loadMediaBlob(serverId);
      if (!audio) return undefined;
      return {
        id: r.id,
        title: media?.attributes?.topic ?? '',
        note: media?.attributes?.note ?? '',
        name: media?.attributes?.performedBy ?? '',
        selection: { start, end },
        audio,
        versionId: null,
      };
    })
  );
  return replacements.filter((r) => r !== undefined);
};
