import Memory from '@orbit/memory';
import { RecordOperation, RecordTransformBuilder } from '@orbit/records';
import { MediaFileD, Plan } from '../model';
import { related } from './related';

/** Point a project's mediafiles at the media files extraction renamed. */
export const mediaRenameOps = (
  memory: Memory,
  projectId: string,
  rename: Record<string, string>
): RecordOperation[] => {
  const tb = new RecordTransformBuilder();
  const planIds = (memory.cache.query((q) => q.findRecords('plan')) as Plan[])
    .filter((p) => related(p, 'project') === projectId)
    .map((p) => p.id);
  return (
    memory.cache.query((q) => q.findRecords('mediafile')) as MediaFileD[]
  ).flatMap((m) => {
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
