import { RecordOperation } from '@orbit/records';
import { useGlobal } from '../context/useGlobal';
import { originalReplacementIds } from './originalReplacements';
import { unversionedReplacementRecords } from './unversionedReplacements';

/**
 * Deletes the passage's replacements that don't belong to a version. With
 * keepOriginals, the originals lose their selection instead, which preserves
 * them for reuse.
 */
export const useDeleteUnversionedReplacements = () => {
  const [memory] = useGlobal('memory');

  return async (passageId: string, keepOriginals = false) => {
    const unversioned = unversionedReplacementRecords(memory, passageId);
    if (!unversioned.length) return;
    const originals = keepOriginals
      ? originalReplacementIds(memory, passageId)
      : new Set<string>();
    await memory.update((t) =>
      unversioned.flatMap((r): RecordOperation[] =>
        originals.has(r.id)
          ? [
              t.replaceAttribute(r, 'selectionStart', null).toOperation(),
              t.replaceAttribute(r, 'selectionEnd', null).toOperation(),
            ]
          : [t.removeRecord(r).toOperation()]
      )
    );
  };
};
