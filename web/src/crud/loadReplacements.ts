import type Memory from '@orbit/memory';

import { MediaReplacementD } from '../model/mediareplacement';
import { Replacement } from '../model/replacement';
import { related } from './related';
import { findRecord } from './tryFindRecord';
import type { LoadMediaBlob } from './useLoadMediaBlob';

/** Loads replacement records with their audio, leaving out any whose audio couldn't be loaded. */
export const loadReplacements = async (
  memory: Memory,
  records: MediaReplacementD[],
  loadMediaBlob: LoadMediaBlob
): Promise<Replacement[]> => {
  const replacements = await Promise.all(
    records.map(async (r) => {
      const { selectionStart: start, selectionEnd: end } = r.attributes;
      if (start == null || end == null) return undefined;
      const mediaId = related(r, 'replacementMediafile') as string;
      const media = findRecord(memory, 'mediafile', mediaId);
      const audio = await loadMediaBlob(mediaId);
      if (!audio) return undefined;
      return {
        id: r.id,
        title: media?.attributes?.topic ?? '',
        note: media?.attributes?.note ?? '',
        name: media?.attributes?.performedBy ?? '',
        selection: { start, end },
        audio,
        versionId: related(r, 'outputMediafile') as string | null,
      };
    })
  );
  return replacements.filter((r) => r !== undefined);
};
