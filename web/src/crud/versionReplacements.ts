import type Memory from '@orbit/memory';

import { loadReplacements } from './loadReplacements';
import { related } from './related';
import { findRecords } from './tryFindRecord';
import type { LoadMediaBlob } from './useLoadMediaBlob';

/** The replacements an AI-rendered version was made with, whose audio could be loaded. */
export const versionReplacements = (
  memory: Memory,
  passageId: string,
  versionId: string,
  loadMediaBlob: LoadMediaBlob
) =>
  loadReplacements(
    memory,
    findRecords(memory, 'mediareplacement').filter(
      (r) =>
        related(r, 'passage') === passageId &&
        related(r, 'outputMediafile') === versionId
    ),
    loadMediaBlob
  );
