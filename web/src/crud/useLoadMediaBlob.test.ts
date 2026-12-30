import { renderHook } from '@testing-library/react';

const mockMemory = {
  keyMap: {
    idToKey: (_table: string, _key: string, id: string) =>
      id === 'mf-1' ? 'server-1' : undefined,
  },
};
const mockFetchUrl = jest.fn();
const mockFindLocalMediaBlob = jest.fn();
const mockLoadBlobAsync = jest.fn();

jest.mock('../context/useGlobal', () => ({
  useGlobal: (key: string) => [key === 'memory' ? mockMemory : 'reporter'],
}));
jest.mock('./useFetchUrlNow', () => ({
  useFetchUrlNow: () => mockFetchUrl,
}));
jest.mock('./findLocalMediaBlob', () => ({
  findLocalMediaBlob: (...args: unknown[]) => mockFindLocalMediaBlob(...args),
}));
jest.mock('./localMediaBlobIds', () => ({
  localMediaBlobIds: (_memory: unknown, id: string) => [id, `alias-${id}`],
}));
jest.mock('../utils/loadBlob', () => ({
  loadBlobAsync: (url: string) => mockLoadBlobAsync(url),
}));

import { loadMediaUrlBlob, useLoadMediaBlob } from './useLoadMediaBlob';

const LOCAL = new Blob(['local'], { type: 'audio/webm' });
const CLOUD = new Blob(['cloud'], { type: 'audio/mpeg' });

beforeEach(() => {
  jest.clearAllMocks();
  mockFindLocalMediaBlob.mockResolvedValue(LOCAL);
  mockLoadBlobAsync.mockResolvedValue(CLOUD);
});

describe('loadMediaUrlBlob', () => {
  it('reads a local-media: path from the Local Media Blob store', async () => {
    await expect(
      loadMediaUrlBlob('local-media:mf-1', undefined, 'reporter')
    ).resolves.toBe(LOCAL);
    expect(mockFindLocalMediaBlob).toHaveBeenCalledWith(
      ['mf-1', 'alias-mf-1'],
      'reporter'
    );
    expect(mockLoadBlobAsync).not.toHaveBeenCalled();
  });

  it('resolves undefined when the Local Media Blob is gone', async () => {
    mockFindLocalMediaBlob.mockResolvedValue(undefined);
    await expect(
      loadMediaUrlBlob('local-media:mf-1', undefined, 'reporter')
    ).resolves.toBeUndefined();
    expect(mockLoadBlobAsync).not.toHaveBeenCalled();
  });

  it('downloads any other url', async () => {
    await expect(
      loadMediaUrlBlob('https://s3/a.mp3', undefined, 'reporter')
    ).resolves.toBe(CLOUD);
    expect(mockLoadBlobAsync).toHaveBeenCalledWith('https://s3/a.mp3');
    expect(mockFindLocalMediaBlob).not.toHaveBeenCalled();
  });
});

describe('useLoadMediaBlob', () => {
  const load = () => renderHook(() => useLoadMediaBlob()).result.current;

  it('resolves undefined without an id, or for a take not on the server', async () => {
    await expect(load()(undefined)).resolves.toBeUndefined();
    await expect(load()('mf-local-only')).resolves.toBeUndefined();
    expect(mockFetchUrl).not.toHaveBeenCalled();
  });

  it('plays a take stored on this device', async () => {
    mockFetchUrl.mockResolvedValue('local-media:mf-1');
    await expect(load()('mf-1')).resolves.toBe(LOCAL);
    expect(mockFetchUrl).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'server-1' })
    );
  });

  it('downloads a cloud take', async () => {
    mockFetchUrl.mockResolvedValue('https://s3/a.mp3');
    await expect(load()('mf-1')).resolves.toBe(CLOUD);
  });
});
