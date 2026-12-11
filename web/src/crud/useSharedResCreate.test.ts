import MemorySource from '@orbit/memory';
import { renderHook } from '@testing-library/react';
import { schema } from '../schema';
import { related } from './related';
import { findRecords } from './tryFindRecord';
import { useSharedResCreate } from './useSharedResCreate';

let mockMemory: MemorySource;
const user = 'user-1';

jest.mock('../context/useGlobal', () => ({
  useGlobal: (key: string) => [key === 'memory' ? mockMemory : user],
}));
jest.mock('.', () => ({
  useArtifactCategory: () => ({ localizedArtifactCategory: (n: string) => n }),
}));

describe('useSharedResCreate', () => {
  beforeEach(() => {
    mockMemory = new MemorySource({ schema });
  });

  // AddRecord assigns the new id, so every link must use that same id.
  it('links the new sharedresource to passage, cluster, category and media', async () => {
    const { result } = renderHook(() =>
      useSharedResCreate({
        passage: { type: 'passage', id: 'psg-1' },
        cluster: { type: 'organization', id: 'org-1' },
      })
    );

    await result.current({
      title: 'Title',
      mediaId: 'media-1',
      description: '',
      languagebcp47: 'en',
      termsOfUse: '',
      keywords: '',
      linkurl: '',
      note: false,
      category: 'cat-1',
    });

    const [sr] = findRecords(mockMemory, 'sharedresource');
    expect(sr.id).toBeTruthy();
    expect(related(sr, 'passage')).toBe('psg-1');
    expect(related(sr, 'cluster')).toBe('org-1');
    expect(related(sr, 'artifactCategory')).toBe('cat-1');
    expect(related(sr, 'titleMediafile')).toBe('media-1');
  });
});
