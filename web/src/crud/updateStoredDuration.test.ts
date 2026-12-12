import MemorySource from '@orbit/memory';
import { RecordKeyMap } from '@orbit/records';
import type { MediaFileD } from '../model';
import { schema } from '../schema';
import { updateStoredDuration } from './updateStoredDuration';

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

const stored = (memory: MemorySource) =>
  (
    memory.cache.query((q) =>
      q.findRecord({ type: 'mediafile', id: 'm1' })
    ) as MediaFileD
  ).attributes.duration;

const mediafile = (memory: MemorySource) =>
  memory.cache.query((q) =>
    q.findRecord({ type: 'mediafile', id: 'm1' })
  ) as MediaFileD;

describe('updateStoredDuration (TT-6545)', () => {
  it('stores 1 second for audio shorter than a second', async () => {
    const memory = await seed();
    await expect(
      updateStoredDuration(memory, mediafile(memory), 0.4)
    ).resolves.toBe(true);
    expect(stored(memory)).toBe(1);
  });

  it('replaces a stored 0 with the whole seconds played', async () => {
    const memory = await seed(0);
    await updateStoredDuration(memory, mediafile(memory), 2.7);
    expect(stored(memory)).toBe(2);
  });

  it('leaves a matching duration alone', async () => {
    const memory = await seed(2);
    const update = jest.spyOn(memory, 'update');
    await expect(
      updateStoredDuration(memory, mediafile(memory), 2.7)
    ).resolves.toBe(false);
    expect(update).not.toHaveBeenCalled();
  });

  it('stores nothing for audio with no length', async () => {
    const memory = await seed();
    const update = jest.spyOn(memory, 'update');
    await updateStoredDuration(memory, mediafile(memory), 0);
    expect(update).not.toHaveBeenCalled();
  });
});
