import MemorySource from '@orbit/memory';
import { RecordKeyMap } from '@orbit/records';
import type { MediaFileD } from '../model';
import { schema } from '../schema';
import { storeUploadedDuration } from './storeUploadedDuration';

let mockSeconds = 0;
jest.mock('../utils/readAudioDuration', () => ({
  readAudioDuration: () => Promise.resolve(mockSeconds),
}));
jest.mock('../utils/logErrorService', () => ({
  logError: jest.fn(),
  Severity: { info: 0, error: 1, retry: 2 },
}));

const seed = async () => {
  const keyMap = new RecordKeyMap();
  const memory = new MemorySource({ schema, keyMap });
  await memory.update((t) =>
    t.addRecord({
      type: 'mediafile',
      id: 'local-1',
      keys: { remoteId: '501' },
      attributes: { versionNumber: 1, duration: 0 },
    })
  );
  return memory;
};

const stored = (memory: MemorySource) =>
  (
    memory.cache.query((q) =>
      q.findRecord({ type: 'mediafile', id: 'local-1' })
    ) as MediaFileD
  ).attributes.duration;

const audio = (type = 'audio/wav') => new File(['x'], 'take.wav', { type });

describe('storeUploadedDuration (TT-6545)', () => {
  it('stores the length of the uploaded file on the mediafile the server reported', async () => {
    const memory = await seed();
    mockSeconds = 0.4;
    await storeUploadedDuration(memory, '501', audio(), 'reporter');
    expect(stored(memory)).toBe(1);
  });

  it('finds a mediafile created offline by its local id', async () => {
    const memory = await seed();
    mockSeconds = 3.2;
    await storeUploadedDuration(memory, 'local-1', audio(), 'reporter');
    expect(stored(memory)).toBe(3);
  });

  it('leaves the duration alone when the file length is unknown', async () => {
    const memory = await seed();
    mockSeconds = 0;
    await storeUploadedDuration(memory, '501', audio(), 'reporter');
    expect(stored(memory)).toBe(0);
  });

  it('ignores files that are not audio', async () => {
    const memory = await seed();
    mockSeconds = 5;
    await storeUploadedDuration(
      memory,
      '501',
      audio('application/pdf'),
      'reporter'
    );
    expect(stored(memory)).toBe(0);
  });

  it('does nothing when the mediafile is not in memory', async () => {
    const memory = await seed();
    mockSeconds = 5;
    await expect(
      storeUploadedDuration(memory, '999', audio(), 'reporter')
    ).resolves.toBeUndefined();
    expect(stored(memory)).toBe(0);
  });
});
