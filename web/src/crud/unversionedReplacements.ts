import type Memory from '@orbit/memory';

import { loadReplacements } from './loadReplacements';
import { related } from './related';
import { findRecords } from './tryFindRecord';
import type { LoadMediaBlob } from './useLoadMediaBlob';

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
export const unversionedReplacements = (
  memory: Memory,
  passageId: string,
  loadMediaBlob: LoadMediaBlob
) =>
  loadReplacements(
    memory,
    unversionedReplacementRecords(memory, passageId),
    loadMediaBlob
  );
