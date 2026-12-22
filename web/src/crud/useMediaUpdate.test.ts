import { renderHook } from '@testing-library/react';
import { RecordOperation, RecordTransformBuilder } from '@orbit/records';
import type { MediaFileD } from '../model';

const mockUploadFile = jest.fn();
const mockWriteFileLocal = jest.fn();
const mockAxiosGet = jest.fn();
const mockEvict = jest.fn();
const mockCompress = jest.fn();
const mockReporter = {};
// The operations the last memory update applied
let mockOps: RecordOperation[] = [];
const mockMemory = {
  update: jest.fn((build: (t: RecordTransformBuilder) => RecordOperation[]) => {
    mockOps = build(new RecordTransformBuilder());
    return Promise.resolve();
  }),
};

const mockGlobals: Record<string, unknown> = {
  memory: mockMemory,
  user: 'u1',
  errorReporter: mockReporter,
};

jest.mock('../context/useGlobal', () => ({
  useGlobal: (key: string) => [mockGlobals[key], jest.fn()],
}));

jest.mock('../context/TokenProvider', () => ({
  TokenContext: jest
    .requireActual('react')
    .createContext({ state: { accessToken: 'tok' } }),
}));

jest.mock('../store/upload/actions', () => ({
  uploadFile: (...args: unknown[]) => mockUploadFile(...args),
  writeFileLocal: (...args: unknown[]) => mockWriteFileLocal(...args),
}));

jest.mock('../utils', () => ({
  logError: jest.fn(),
  Severity: { info: 'info' },
}));

jest.mock('../utils/compressAudioFile', () => ({
  compressAudioFile: (...args: unknown[]) => mockCompress(...args),
}));

jest.mock('../utils/axios', () => ({
  axiosGet: (...args: unknown[]) => mockAxiosGet(...args),
}));

jest.mock('../utils/evictMediaCache', () => ({
  evictMediaCache: (...args: unknown[]) => mockEvict(...args),
}));

jest.mock('../model/baseModel', () => ({
  UpdateLastModifiedBy: () => [],
}));

import { useMediaUpdate } from './useMediaUpdate';

const recorded = new File(['raw'], 'base_autosave.wav', { type: 'audio/wav' });
const compressed = new File(['small'], 'base_autosave.ogg', {
  type: 'audio/ogg',
});

/** A media file on the server when given a remote id, otherwise only local. */
const media = (remoteId?: string) =>
  ({
    id: 'm1',
    type: 'mediafile',
    ...(remoteId && { keys: { remoteId } }),
    attributes: { audioUrl: 'old.ogg', contentType: 'audio/ogg' },
  }) as unknown as MediaFileD;

const updateMedia = () =>
  renderHook(() => useMediaUpdate('audio/ogg')).result.current;

describe('useMediaUpdate', () => {
  beforeEach(() => {
    mockCompress.mockResolvedValue(compressed);
    mockAxiosGet.mockResolvedValue({
      data: { attributes: { 'audio-url': 'https://put' } },
    });
    mockUploadFile.mockResolvedValue({ statusNum: 0, statusText: '' });
    mockWriteFileLocal.mockResolvedValue({
      relativeMediaPath: 'media/new.ogg',
    });
    mockEvict.mockResolvedValue(undefined);
  });

  it('uploads the compressed audio to a fresh upload URL for a server record', async () => {
    await updateMedia()(media('7'), recorded);

    expect(mockCompress).toHaveBeenCalledWith(
      recorded,
      'audio/ogg',
      expect.any(Function)
    );
    expect(mockAxiosGet).toHaveBeenCalledWith(
      'mediafiles/7/puturl',
      undefined,
      'tok'
    );
    expect(mockUploadFile).toHaveBeenCalledWith(
      expect.objectContaining({ audioUrl: 'https://put' }),
      compressed,
      mockReporter
    );
    expect(mockEvict).toHaveBeenCalledWith('old.ogg');
  });

  // The caller keeps the device's copy of the take in step with the server.
  it('gives back the audio it uploaded', async () => {
    await expect(updateMedia()(media('7'), recorded)).resolves.toBe(compressed);
  });

  it('throws when the upload fails', async () => {
    mockUploadFile.mockRejectedValueOnce(new Error('put failed'));

    await expect(updateMedia()(media('7'), recorded)).rejects.toThrow(
      'put failed'
    );

    expect(mockEvict).not.toHaveBeenCalled();
  });

  it('points a local record at a new local file', async () => {
    await updateMedia()(media(), recorded);

    expect(mockAxiosGet).not.toHaveBeenCalled();
    expect(mockWriteFileLocal).toHaveBeenCalledWith(compressed);
    expect(mockOps).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          op: 'replaceAttribute',
          attribute: 'audioUrl',
          value: 'media/new.ogg',
        }),
        expect.objectContaining({
          op: 'replaceAttribute',
          attribute: 'filesize',
          value: compressed.size,
        }),
      ])
    );
    expect(mockEvict).toHaveBeenCalledWith('old.ogg');
  });
});
