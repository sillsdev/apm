import Memory from '@orbit/memory';
import { UpdateRecordOperation } from '@orbit/records';
import { mediaRenameOps } from './mediaRenameOps';

const plan = (id: string, project: string) => ({
  type: 'plan',
  id,
  relationships: { project: { data: { type: 'project', id: project } } },
});
const media = (id: string, planId: string, audioUrl: string) => ({
  type: 'mediafile',
  id,
  attributes: { audioUrl },
  relationships: { plan: { data: { type: 'plan', id: planId } } },
});

const memoryWith = (records: Record<string, unknown[]>) =>
  ({
    cache: {
      query: (fn: (q: { findRecords: (t: string) => unknown[] }) => unknown) =>
        fn({ findRecords: (t) => records[t] ?? [] }),
    },
  }) as unknown as Memory; // only cache.query is used

describe('mediaRenameOps', () => {
  const rename = { 'media/a.mp3': 'media/a_p1.mp3' };

  it('updates the project media whose path was renamed', () => {
    const memory = memoryWith({
      plan: [plan('p1', 'proj1'), plan('p2', 'proj2')],
      mediafile: [
        media('m1', 'p1', 'media/a.mp3'),
        media('m2', 'p1', 'media/b.mp3'), // not renamed
        media('m3', 'p2', 'media/a.mp3'), // other project
      ],
    });
    const ops = mediaRenameOps(memory, 'proj1', rename);
    expect(ops).toHaveLength(1);
    const op = ops[0] as UpdateRecordOperation;
    expect(op.record.id).toBe('m1');
    expect(op.record.attributes?.audioUrl).toBe('media/a_p1.mp3');
  });

  it('returns nothing with no renames', () => {
    const memory = memoryWith({
      plan: [plan('p1', 'proj1')],
      mediafile: [media('m1', 'p1', 'media/a.mp3')],
    });
    expect(mediaRenameOps(memory, 'proj1', {})).toEqual([]);
  });
});
