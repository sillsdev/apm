import MemorySource from '@orbit/memory';
import { renderHook } from '@testing-library/react';
import type { Replacement } from '../model';
import { schema } from '../schema';
import { related } from './related';
import { findRecord, findRecords } from './tryFindRecord';
import { useSaveUnversionedReplacements } from './useSaveUnversionedReplacements';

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
jest.mock('./useUploadReplacementAudio', () => ({
  useUploadReplacementAudio: () => async () => 'new-clip',
}));

const link = (type: string, id: string) => ({ data: { type, id } });

const replacement = (id: string, start: number): Replacement => ({
  id,
  title: id,
  note: '',
  name: 'Ana',
  selection: { start, end: start + 1 },
  audio: new Blob([id], { type: 'audio/wav' }),
  versionId: null,
});

describe('useSaveUnversionedReplacements', () => {
  it('saves the new ones, deletes the removed ones and clears the old rendering', async () => {
    mockMemory = new MemorySource({ schema });
    await mockMemory.update((t) => [
      t.addRecord({
        type: 'passage',
        id: 'p1',
        attributes: { unversionedRenderingUrl: 'https://s3/rendering.wav' },
      }),
      t.addRecord({ type: 'mediafile', id: 'new-clip' }),
      ...['kept', 'removed'].map((id) =>
        t.addRecord({
          type: 'mediareplacement',
          id,
          attributes: { selectionStart: 1, selectionEnd: 2 },
          relationships: { passage: link('passage', 'p1') },
        })
      ),
    ]);
    const kept = replacement('kept', 1);
    const added = replacement('added', 5);
    const { uploadRecordings, saveUnversionedReplacements } = renderHook(() =>
      useSaveUnversionedReplacements('p1')
    ).result.current;

    const uploads = await uploadRecordings([added]);
    const saved = await saveUnversionedReplacements([kept, added], uploads);

    const newId = saved[1].id;
    expect(saved).toEqual([kept, { ...added, id: newId }]);
    expect(
      findRecords(mockMemory, 'mediareplacement')
        .map((r) => r.id)
        .sort()
    ).toEqual(['kept', newId].sort());
    const record = findRecord(mockMemory, 'mediareplacement', newId);
    expect(record?.attributes).toMatchObject({
      selectionStart: 5,
      selectionEnd: 6,
    });
    expect(related(record, 'replacementMediafile')).toBe('new-clip');
    expect(
      findRecord(mockMemory, 'passage', 'p1')?.attributes
        .unversionedRenderingUrl
    ).toBeNull();
  });
});
