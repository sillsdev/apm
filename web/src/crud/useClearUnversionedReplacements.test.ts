import MemorySource from '@orbit/memory';
import { renderHook } from '@testing-library/react';
import { schema } from '../schema';
import { NamedRegions, updateSegments } from '../utils/namedSegments';
import { storedInfillingTask } from './infillingTask';
import { findRecord } from './tryFindRecord';
import { useClearUnversionedReplacements } from './useClearUnversionedReplacements';

let mockMemory: MemorySource;

jest.mock('../context/useGlobal', () => ({
  useGlobal: (key: string) => [key === 'memory' ? mockMemory : 'user1'],
}));
jest.mock('../utils/logErrorService', () => ({
  logError: jest.fn(),
  Severity: { error: 1 },
}));
// Unused here, and it imports Auth0, which needs a TextEncoder that jsdom lacks.
jest.mock('./useLoadMediaBlob', () => ({}));

const link = (type: string, id: string) => ({ data: { type, id } });

describe('useClearUnversionedReplacements', () => {
  it("clears the rendering, its render job and its replacements, but not a version's", async () => {
    const job = JSON.stringify({ taskId: 'task1', startedAt: 5 });
    mockMemory = new MemorySource({ schema });
    await mockMemory.update((t) => [
      t.addRecord({
        type: 'passage',
        id: 'p1',
        attributes: { unversionedRenderingUrl: 'https://s3/rendering.wav' },
      }),
      t.addRecord({
        type: 'mediafile',
        id: 'v1',
        attributes: {
          segments: updateSegments(NamedRegions.Infilling, '{}', job),
        },
        relationships: { passage: link('passage', 'p1') },
      }),
      t.addRecord({
        type: 'mediafile',
        id: 'clip1',
        attributes: { topic: 'Intro' },
      }),
      t.addRecord({
        type: 'mediafile',
        id: 'clip2',
        attributes: { topic: 'Verse' },
      }),
      t.addRecord({
        type: 'mediareplacement',
        id: 'unversioned',
        attributes: { selectionStart: 1, selectionEnd: 2 },
        relationships: {
          passage: link('passage', 'p1'),
          replacementMediafile: link('mediafile', 'clip1'),
        },
      }),
      t.addRecord({
        type: 'mediareplacement',
        id: 'versioned',
        attributes: { selectionStart: 5, selectionEnd: 6 },
        relationships: {
          passage: link('passage', 'p1'),
          replacementMediafile: link('mediafile', 'clip2'),
          outputMediafile: link('mediafile', 'v1'),
        },
      }),
    ]);
    const { result } = renderHook(() => useClearUnversionedReplacements());

    await result.current('p1');

    const start = (id: string) =>
      findRecord(mockMemory, 'mediareplacement', id)?.attributes.selectionStart;
    expect(
      findRecord(mockMemory, 'passage', 'p1')?.attributes
        .unversionedRenderingUrl
    ).toBeNull();
    expect(
      storedInfillingTask(findRecord(mockMemory, 'mediafile', 'v1'))
    ).toBeUndefined();
    // Without a selection, the recording is only under Previous Replacements.
    expect(start('unversioned')).toBeNull();
    expect(start('versioned')).toBe(5);
  });
});
