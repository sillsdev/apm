import Memory from '@orbit/memory';
import { RecordOperation, RecordTransformBuilder } from '@orbit/records';
import { findRecords } from './tryFindRecord';
import { related } from './related';

/** Point a project's mediafiles at the media files extraction renamed. */
export const mediaRenameOps = (
  memory: Memory,
  projectId: string,
  rename: Record<string, string>
): RecordOperation[] => {
  const tb = new RecordTransformBuilder();
  const planIds = findRecords(memory, 'plan')
    .filter((p) => related(p, 'project') === projectId)
    .map((p) => p.id);
  return findRecords(memory, 'mediafile').flatMap((m) => {
    const audioUrl = m.attributes?.audioUrl ?? '';
    return planIds.includes(related(m, 'plan')) &&
      Object.hasOwn(rename, audioUrl)
      ? [
          tb
            .updateRecord({
              ...m,
              attributes: { ...m.attributes, audioUrl: rename[audioUrl] },
            })
            .toOperation(),
        ]
      : [];
  });
};
