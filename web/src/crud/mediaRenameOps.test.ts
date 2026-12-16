import Memory from '@orbit/memory';
import { UpdateRecordOperation } from '@orbit/records';
import { mediaRenameOps } from './mediaRenameOps';

const media = (id: string, audioUrl: string) => ({
  type: 'mediafile',
  id,
  attributes: { audioUrl },
});

// local ids by remote id, and the records by local id
const memoryWith = (
  remote: Record<string, string>,
  records: ReturnType<typeof media>[]
) =>
  ({
    keyMap: { keyToId: (_t: string, _k: string, id: string) => remote[id] },
    cache: {
      query: (
        fn: (q: { findRecord: (r: { id: string }) => unknown }) => unknown
      ) =>
        fn({
          findRecord: ({ id }) => {
            const rec = records.find((r) => r.id === id);
            if (!rec) throw new Error('not found');
            return rec;
          },
        }),
    },
  }) as unknown as Memory; // only keyMap.keyToId and cache.query are used

describe('mediaRenameOps', () => {
  const from = 'media/a.mp3';
  const to = 'media/a_p1.mp3';

  it('updates the archive record by its remote id, in any plan', () => {
    const memory = memoryWith({ '96022': 'local-1' }, [
      media('local-1', from),
      media('local-2', from), // another project's record, same old path
    ]);
    const ops = mediaRenameOps(memory, [{ id: '96022', from, to }]);
    expect(ops).toHaveLength(1);
    const op = ops[0] as UpdateRecordOperation;
    expect(op.record.id).toBe('local-1');
    expect(op.record.attributes?.audioUrl).toBe(to);
  });

  it('uses the id as is when it is not a remote id', () => {
    const memory = memoryWith({}, [media('local-1', from)]);
    expect(mediaRenameOps(memory, [{ id: 'local-1', from, to }])).toHaveLength(
      1
    );
  });

  it('leaves records that moved on, or are missing', () => {
    const memory = memoryWith({ '1': 'local-1' }, [
      media('local-1', 'media/other.mp3'),
    ]);
    expect(
      mediaRenameOps(memory, [
        { id: '1', from, to },
        { id: '2', from, to },
      ])
    ).toEqual([]);
  });
});
