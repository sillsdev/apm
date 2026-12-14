import { RecordTransformBuilder } from '@orbit/records';

import { useGlobal } from '../context/useGlobal';
import { UpdateRelatedRecord } from '../model/baseModel';
import { unversionedReplacementRecords } from './unversionedReplacements';

/** Puts the passage's unversioned replacements into the given version. */
export const useAssociateReplacementsWithVersion = () => {
  const [memory] = useGlobal('memory');
  const [user] = useGlobal('user');

  return async (passageId: string, outputMediafileId: string) => {
    const unversioned = unversionedReplacementRecords(memory, passageId);
    if (!unversioned.length) return;
    const t = new RecordTransformBuilder();
    await memory.update(
      unversioned.flatMap((r) =>
        UpdateRelatedRecord(
          t,
          r,
          'outputMediafile',
          'mediafile',
          outputMediafileId,
          user
        )
      )
    );
  };
};
