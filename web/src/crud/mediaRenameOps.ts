import Memory from '@orbit/memory';
import {
  RecordKeyMap,
  RecordOperation,
  RecordTransformBuilder,
} from '@orbit/records';
import { MediaFileD } from '../model';
import { MediaRename } from '../utils/extractPtf';
import { findRecord } from './tryFindRecord';
import { remoteIdGuid } from './remoteId';

/**
 * Point each renamed PTF mediafile record at its new media path. Records are
 * found by their archive id, so supporting-plan media is included and a record
 * from another project with the same old path is left alone.
 */
export const mediaRenameOps = (
  memory: Memory,
  renames: MediaRename[]
): RecordOperation[] => {
  const tb = new RecordTransformBuilder();
  const keyMap = memory.keyMap as RecordKeyMap;
  return renames.flatMap(({ id, from, to }) => {
    const localId = remoteIdGuid('mediafile', id, keyMap) || id;
    const m = findRecord(memory, 'mediafile', localId) as
      MediaFileD | undefined; // findRecord is untyped; the table is mediafile
    return m?.attributes?.audioUrl === from
      ? [
          tb
            .updateRecord({
              ...m,
              attributes: { ...m.attributes, audioUrl: to },
            })
            .toOperation(),
        ]
      : [];
  });
};
