import MemorySource from '@orbit/memory';
import { RecordKeyMap } from '@orbit/records';
import { renderHook } from '@testing-library/react';
import type { MediaFileD } from '../../model';
import { schema } from '../../schema';

let mockMemory: MemorySource;
jest.mock('../../context/useGlobal', () => ({
  useGlobal: (key: string) => [
    key === 'memory' ? mockMemory : 'reporter',
    jest.fn(),
  ],
}));

// The passage's latest version; which one that is belongs to crud/media.
jest.mock('../../crud/media', () => ({
  getVernacularMediaRec: () =>
    mockMemory.cache.query((q) =>
      q.findRecord({ type: 'mediafile', id: 'latest' })
    ),
}));

jest.mock('../../utils/logErrorService', () => ({
  logError: jest.fn(),
  Severity: { info: 0, error: 1, retry: 2 },
}));

import { useSyncTakeDuration } from './useSyncTakeDuration';

const savedBlob = new Blob(['saved'], { type: 'audio/wav' });

const seed = async (duration: number) => {
  mockMemory = new MemorySource({ schema, keyMap: new RecordKeyMap() });
  await mockMemory.update((t) =>
    t.addRecord({
      type: 'mediafile',
      id: 'latest',
      attributes: { versionNumber: 2, duration },
    })
  );
};

const stored = () =>
  (
    mockMemory.cache.query((q) =>
      q.findRecord({ type: 'mediafile', id: 'latest' })
    ) as MediaFileD
  ).attributes.duration;

const decoded = async (
  seconds: number,
  over: Partial<Parameters<typeof useSyncTakeDuration>[0]> = {}
) => {
  const { result } = renderHook(() =>
    useSyncTakeDuration({
      passageId: 'p1',
      recording: false,
      currentBlob: savedBlob,
      savedBlob,
      ...over,
    })
  );
  result.current(seconds);
  // The write is fire and forget; let it land.
  await new Promise((resolve) => setTimeout(resolve));
};

describe('useSyncTakeDuration (TT-6545)', () => {
  it('stores at least 1 second for a shorter saved version', async () => {
    await seed(0);
    await decoded(0.4);
    expect(stored()).toBe(1);
  });

  it('repairs a saved version whose duration is wrong', async () => {
    await seed(0);
    await decoded(46.7);
    expect(stored()).toBe(46);
  });

  it('does not store a recording preview length on the saved version', async () => {
    await seed(4);
    await decoded(9, { recording: true });
    expect(stored()).toBe(4);
  });

  it('does not store the length of an edit that is not saved yet', async () => {
    await seed(4);
    await decoded(9, { currentBlob: new Blob(['edit']) });
    expect(stored()).toBe(4);
  });
});
