import Memory from '@orbit/memory';
import {
  RecordKeyMap,
  RecordSchema,
  type InitializedRecord,
} from '@orbit/records';
import { localMediaBlobIds } from './localMediaBlobIds';

const schema = new RecordSchema({
  models: {
    mediafile: {
      keys: { remoteId: {} },
      attributes: { offlineId: { type: 'string' } },
    },
  },
});

const memoryWith = async (records: InitializedRecord[]) => {
  const memory = new Memory({ schema, keyMap: new RecordKeyMap() });
  await memory.sync((t) => records.map((r) => t.addRecord(r)));
  return memory;
};

describe('localMediaBlobIds', () => {
  it('lists the Orbit id, then the server id, then the offline id', async () => {
    const memory = await memoryWith([
      {
        type: 'mediafile',
        id: 'mf-1',
        keys: { remoteId: '1234' },
        attributes: { offlineId: 'key-1' },
      },
    ]);
    expect(localMediaBlobIds(memory, 'mf-1')).toEqual([
      'mf-1',
      '1234',
      'key-1',
    ]);
  });

  it('is the id alone for a local-only record (no server id yet)', async () => {
    const memory = await memoryWith([{ type: 'mediafile', id: 'key-1' }]);
    expect(localMediaBlobIds(memory, 'key-1')).toEqual(['key-1']);
  });

  it('lists an id only once when the offline id is the record id', async () => {
    const memory = await memoryWith([
      { type: 'mediafile', id: 'key-1', attributes: { offlineId: 'key-1' } },
    ]);
    expect(localMediaBlobIds(memory, 'key-1')).toEqual(['key-1']);
  });

  it('is the id alone when the record is not in memory', async () => {
    const memory = await memoryWith([]);
    expect(localMediaBlobIds(memory, 'mf-9')).toEqual(['mf-9']);
    expect(localMediaBlobIds(undefined, 'mf-9')).toEqual(['mf-9']);
  });

  it('is empty for an empty id', async () => {
    const memory = await memoryWith([]);
    expect(localMediaBlobIds(memory, '')).toEqual([]);
  });
});
