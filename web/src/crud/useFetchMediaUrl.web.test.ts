// Web (non-Electron) read path of useFetchMediaUrl: Local Media Blob first,
// else the cloud url.
const mockFindLocalMediaBlob = jest.fn();
const mockFetchUrl = jest.fn();
const mockSaveStreamedMedia = jest.fn();
const mockStorableMediaTarget = jest.fn();

jest.mock('../../api-variable', () => ({ isElectron: false }));
jest.mock('./findLocalMediaBlob', () => ({
  findLocalMediaBlob: (...args: unknown[]) => mockFindLocalMediaBlob(...args),
}));
jest.mock('./useFetchUrlNow', () => ({
  useFetchUrlNow: () => mockFetchUrl,
}));
jest.mock('./saveStreamedMedia', () => ({
  saveStreamedMedia: (...args: unknown[]) => mockSaveStreamedMedia(...args),
}));
jest.mock('./storableMediaTarget', () => ({
  storableMediaTarget: (...args: unknown[]) => mockStorableMediaTarget(...args),
}));
jest.mock('../crud', () => ({
  remoteIdGuid: jest.fn(),
  remoteId: jest.fn(),
}));
jest.mock('../utils/dataPath', () => ({ dataPath: jest.fn(), PathType: {} }));
jest.mock('../utils', () => ({
  infoMsg: jest.fn(),
  logError: jest.fn(),
  Severity: { info: 0, error: 1, retry: 2 },
}));
jest.mock('../context/useGlobal', () => ({
  useGlobal: () => [undefined, jest.fn()],
  useGetGlobal: () => () => false,
}));
jest.mock('react-redux', () => ({
  useSelector: () => ({ expiredToken: 'expired' }),
  shallowEqual: jest.fn(),
}));
jest.mock('../selector', () => ({ sharedSelector: jest.fn() }));

import { act, renderHook, waitFor } from '@testing-library/react';
import { MediaSt, useFetchMediaUrl } from './useFetchMediaUrl';

const MEDIA_ID = 'b6c1e2f0-0000-4000-8000-000000000001';

describe('useFetchMediaUrl (web)', () => {
  const createObjectURL = jest.fn();
  const revokeObjectURL = jest.fn();

  beforeAll(() => {
    // jsdom has no object-url support.
    Object.assign(URL, { createObjectURL, revokeObjectURL });
  });

  beforeEach(() => {
    mockFindLocalMediaBlob.mockReset();
    mockFetchUrl.mockReset();
    mockSaveStreamedMedia.mockReset().mockResolvedValue({
      ok: true,
      path: `local-media:${MEDIA_ID}`,
    });
    mockStorableMediaTarget.mockReset().mockReturnValue({
      mediafileId: MEDIA_ID,
      projectId: 'proj-1',
    });
    createObjectURL.mockReset().mockReturnValue('blob:local-1');
    revokeObjectURL.mockReset();
  });

  it('plays the Local Media Blob without asking the cloud', async () => {
    const blob = new Blob(['abc'], { type: 'audio/mpeg' });
    mockFindLocalMediaBlob.mockResolvedValue(blob);
    const { result } = renderHook(() => useFetchMediaUrl());

    act(() => result.current.fetchMediaUrl({ id: MEDIA_ID }));

    await waitFor(() =>
      expect(result.current.mediaState.status).toBe(MediaSt.FETCHED)
    );
    expect(result.current.mediaState.url).toBe('blob:local-1');
    expect(mockFindLocalMediaBlob).toHaveBeenCalledWith([MEDIA_ID], undefined);
    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(mockFetchUrl).not.toHaveBeenCalled();
  });

  it('after a cloud miss, plays the Local Media Blob when fetchUrl saved it', async () => {
    const blob = new Blob(['from-cloud'], { type: 'audio/mpeg' });
    mockFindLocalMediaBlob
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(blob);
    mockFetchUrl.mockResolvedValue(`local-media:${MEDIA_ID}`);
    const { result } = renderHook(() => useFetchMediaUrl());

    act(() => result.current.fetchMediaUrl({ id: MEDIA_ID }));

    await waitFor(() =>
      expect(result.current.mediaState.status).toBe(MediaSt.FETCHED)
    );
    expect(result.current.mediaState.url).toBe('blob:local-1');
    expect(mockFetchUrl).toHaveBeenCalled();
    expect(createObjectURL).toHaveBeenCalledWith(blob);
  });

  it('falls back to the cloud url when download does not yield a local blob', async () => {
    mockFindLocalMediaBlob.mockResolvedValue(undefined);
    mockFetchUrl.mockResolvedValue('https://s3.example/a.mp3');
    const { result } = renderHook(() => useFetchMediaUrl());

    act(() => result.current.fetchMediaUrl({ id: MEDIA_ID }));

    await waitFor(() =>
      expect(result.current.mediaState.status).toBe(MediaSt.FETCHED)
    );
    expect(result.current.mediaState.url).toBe('https://s3.example/a.mp3');
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  describe('stream', () => {
    const signedUrl = 'https://s3.example/a.ogg?sig=1';

    const streamed = async () => {
      mockFindLocalMediaBlob.mockResolvedValue(undefined);
      mockFetchUrl.mockResolvedValue(signedUrl);
      const hook = renderHook(() => useFetchMediaUrl());
      act(() =>
        hook.result.current.fetchMediaUrl({ id: MEDIA_ID, stream: true })
      );
      await waitFor(() =>
        expect(hook.result.current.mediaState.url).toBe(signedUrl)
      );
      return hook;
    };

    it('asks fetchUrl to stream and plays the signed url', async () => {
      await streamed();

      expect(mockFetchUrl).toHaveBeenCalledTimes(1);
      expect(mockFetchUrl.mock.calls[0][0]).toMatchObject({ stream: true });
      expect(mockSaveStreamedMedia).not.toHaveBeenCalled();
    });

    it('saves the streamed url into the project it was played in', async () => {
      const { result } = await streamed();

      await act(async () => result.current.saveStreamedCopy());

      expect(mockSaveStreamedMedia).toHaveBeenCalledWith(
        expect.objectContaining({
          mediafileId: MEDIA_ID,
          projectId: 'proj-1',
          audioUrl: signedUrl,
        })
      );
    });

    it('plays the saved device copy next', async () => {
      const { result } = await streamed();
      const blob = new Blob(['saved'], { type: 'audio/ogg' });
      mockFindLocalMediaBlob.mockResolvedValue(blob);

      await act(async () => result.current.saveStreamedCopy());

      await waitFor(() =>
        expect(result.current.mediaState.url).toBe('blob:local-1')
      );
      expect(createObjectURL).toHaveBeenCalledWith(blob);
    });

    it('keeps the stream when the save fails', async () => {
      const { result } = await streamed();
      mockSaveStreamedMedia.mockResolvedValue({ ok: false, path: signedUrl });

      await act(async () => result.current.saveStreamedCopy());

      expect(result.current.mediaState.url).toBe(signedUrl);
      expect(mockFindLocalMediaBlob).toHaveBeenCalledTimes(1);
    });

    it('keeps the current url when the save lands after the request changed', async () => {
      const { result } = await streamed();
      let finishSave: (r: { ok: boolean; path: string }) => void = () =>
        undefined;
      mockSaveStreamedMedia.mockReturnValueOnce(
        new Promise((r) => {
          finishSave = r;
        })
      );
      act(() => result.current.saveStreamedCopy());
      mockFetchUrl.mockResolvedValue('https://s3.example/b.ogg');
      act(() => result.current.fetchMediaUrl({ id: 'other-id' }));
      await waitFor(() =>
        expect(result.current.mediaState.url).toBe('https://s3.example/b.ogg')
      );
      mockFindLocalMediaBlob.mockResolvedValue(new Blob(['late']));

      await act(async () =>
        finishSave({ ok: true, path: `local-media:${MEDIA_ID}` })
      );

      expect(result.current.mediaState.url).toBe('https://s3.example/b.ogg');
      expect(createObjectURL).not.toHaveBeenCalled();
    });

    it('saves once, however often playback stops', async () => {
      const { result } = await streamed();

      await act(async () => {
        result.current.saveStreamedCopy();
        result.current.saveStreamedCopy();
      });

      expect(mockSaveStreamedMedia).toHaveBeenCalledTimes(1);
    });

    it('keeps saveStreamedCopy the same function across renders', async () => {
      const { result, rerender } = await streamed();
      const first = result.current.saveStreamedCopy;

      rerender();

      expect(result.current.saveStreamedCopy).toBe(first);
    });

    it('saves nothing for media this device does not keep', async () => {
      mockStorableMediaTarget.mockReturnValue(undefined);
      const { result } = await streamed();

      await act(async () => result.current.saveStreamedCopy());

      expect(mockSaveStreamedMedia).not.toHaveBeenCalled();
    });

    it('saves nothing when the url was not streamed', async () => {
      mockFindLocalMediaBlob.mockResolvedValue(undefined);
      mockFetchUrl.mockResolvedValue(signedUrl);
      const { result } = renderHook(() => useFetchMediaUrl());
      act(() => result.current.fetchMediaUrl({ id: MEDIA_ID }));
      await waitFor(() =>
        expect(result.current.mediaState.url).toBe(signedUrl)
      );

      await act(async () => result.current.saveStreamedCopy());

      expect(mockSaveStreamedMedia).not.toHaveBeenCalled();
    });
  });

  it('releases the local object url when the media is cleared', async () => {
    mockFindLocalMediaBlob.mockResolvedValue(new Blob(['abc']));
    const { result } = renderHook(() => useFetchMediaUrl());

    act(() => result.current.fetchMediaUrl({ id: MEDIA_ID }));
    await waitFor(() =>
      expect(result.current.mediaState.url).toBe('blob:local-1')
    );
    expect(revokeObjectURL).not.toHaveBeenCalled();

    act(() => result.current.fetchMediaUrl({ id: '' }));
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:local-1');
  });

  it('releases the local object url on unmount', async () => {
    mockFindLocalMediaBlob.mockResolvedValue(new Blob(['abc']));
    const { result, unmount } = renderHook(() => useFetchMediaUrl());

    act(() => result.current.fetchMediaUrl({ id: MEDIA_ID }));
    await waitFor(() =>
      expect(result.current.mediaState.url).toBe('blob:local-1')
    );
    unmount();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:local-1');
  });

  it('ignores a local result that arrives after the request changed', async () => {
    let resolveFirst: (b: Blob | undefined) => void = () => undefined;
    mockFindLocalMediaBlob
      .mockReturnValueOnce(
        new Promise<Blob | undefined>((r) => {
          resolveFirst = r;
        })
      )
      .mockResolvedValueOnce(undefined);
    mockFetchUrl.mockResolvedValue('https://s3.example/b.mp3');
    const { result } = renderHook(() => useFetchMediaUrl());

    act(() => result.current.fetchMediaUrl({ id: MEDIA_ID }));
    act(() => result.current.fetchMediaUrl({ id: 'other-id' }));
    await waitFor(() =>
      expect(result.current.mediaState.url).toBe('https://s3.example/b.mp3')
    );
    await act(async () => resolveFirst(new Blob(['stale'])));

    expect(result.current.mediaState.url).toBe('https://s3.example/b.mp3');
    expect(createObjectURL).not.toHaveBeenCalled();
  });
});
