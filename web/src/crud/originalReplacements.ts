import type Memory from '@orbit/memory';
import { RecordKeyMap } from '@orbit/records';

import { MediaReplacementD } from '../model/mediareplacement';
import { related } from './related';
import { remoteIdNum } from './remoteId';
import { findRecord, findRecords } from './tryFindRecord';

/**
 * The ids of the passage's original replacements: for each title + note, the
 * one with the lowest id. Originals are never edited; edits go to copies.
 */
export const originalReplacementIds = (
  memory: Memory,
  passageId: string,
  replacements = findRecords(memory, 'mediareplacement')
) => {
  const keyMap = memory.keyMap as RecordKeyMap;
  // A replacement with no remote id yet is newer than any that has one.
  const order = (r: MediaReplacementD) =>
    remoteIdNum('mediareplacement', r.id, keyMap) || Infinity;
  const originals = new Map<string, MediaReplacementD>();
  for (const r of replacements) {
    if (related(r, 'passage') !== passageId) continue;
    const media = findRecord(
      memory,
      'mediafile',
      related(r, 'replacementMediafile')
    );
    const key = JSON.stringify([
      media?.attributes?.topic ?? '',
      media?.attributes?.note ?? '',
    ]);
    const first = originals.get(key);
    if (!first || order(r) < order(first)) originals.set(key, r);
  }
  return new Set([...originals.values()].map((r) => r.id));
};
