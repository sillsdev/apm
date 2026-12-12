import MemorySource from '@orbit/memory';
import { RecordKeyMap } from '@orbit/records';
import type { MediaFileD } from '../model';
import { schema } from '../schema';
import { updateStoredDuration } from './updateStoredDuration';

const mockLogError = jest.fn();
jest.mock('../utils/logErrorService', () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
  Severity: { info: 0, error: 1, retry: 2 },
}));

const reporter = 'reporter';

const seed = async (duration?: number) => {
  const memory = new MemorySource({ schema, keyMap: new RecordKeyMap() });
  await memory.update((t) =>
    t.addRecord({
      type: 'mediafile',
      id: 'm1',
      attributes: {
        versionNumber: 1,
        ...(duration !== undefined && { duration }),
      },
    })
  );
  return memory;
};

const mediafile = (memory: MemorySource) =>
  memory.cache.query((q) =>
    q.findRecord({ type: 'mediafile', id: 'm1' })
  ) as MediaFileD;

const stored = (memory: MemorySource) => mediafile(memory).attributes.duration;

describe('updateStoredDuration (TT-6545)', () => {
  beforeEach(() => mockLogError.mockClear());

  it('stores 1 second for audio shorter than a second', async () => {
    const memory = await seed();
    await expect(
      updateStoredDuration(memory, mediafile(memory), 0.4, reporter)
    ).resolves.toBe(true);
    expect(stored(memory)).toBe(1);
  });

  it('replaces a stored 0 with the whole seconds played', async () => {
    const memory = await seed(0);
    await updateStoredDuration(memory, mediafile(memory), 2.7, reporter);
    expect(stored(memory)).toBe(2);
  });

  it('leaves a matching duration alone', async () => {
    const memory = await seed(2);
    await expect(
      updateStoredDuration(memory, mediafile(memory), 2.7, reporter)
    ).resolves.toBe(false);
    expect(stored(memory)).toBe(2);
  });

  it('stores nothing for audio with no length', async () => {
    const memory = await seed();
    await expect(
      updateStoredDuration(memory, mediafile(memory), 0, reporter)
    ).resolves.toBe(false);
    expect(stored(memory)).toBeUndefined();
  });

  it('logs a failed write instead of rejecting', async () => {
    const memory = await seed(0);
    memory.update = () => Promise.reject(new Error('write failed'));
    await expect(
      updateStoredDuration(memory, mediafile(memory), 3, reporter)
    ).resolves.toBe(false);
    expect(mockLogError).toHaveBeenCalledWith(1, reporter, expect.anything());
  });
});
