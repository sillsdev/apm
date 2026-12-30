import {
  jest,
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
} from '@jest/globals';
import { createElement, type ContextType, type ReactNode } from 'react';
import { renderHook, act, waitFor } from '@testing-library/react';

const mockGetGlobal = jest.fn<(key: string) => boolean>(() => true);

jest.mock('../context/useGlobal', () => ({
  useGlobal: () => [undefined, jest.fn()],
  useGetGlobal: () => mockGetGlobal,
}));

jest.mock('../context/TokenProvider', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return { TokenContext: React.createContext(null) };
});

jest.mock('./axios', () => ({
  axiosDelete: jest.fn(),
  axiosGet: jest.fn(),
  axiosPost: jest.fn(),
  axiosPostFile: jest.fn(),
}));

jest.mock('./logErrorService', () => ({
  __esModule: true,
  default: jest.fn(),
  Severity: { error: 'error', info: 'info' },
}));

jest.mock('../store/upload/actions', () => ({
  uploadFile: jest.fn(),
}));

jest.mock('../store/upload/uploadRetry', () => ({
  runWithUploadRetries: (work: () => Promise<void>) => work(),
}));

jest.mock('./loadBlob', () => ({
  loadBlobAsync: jest.fn(),
}));

import { AudioAiFunc, S3_POLL_MAX_WAIT_MS, useAudioAi } from './useAudioAi';
import {
  AudioAiError,
  AudioAiErrorCode,
  AudioAiTimeoutError,
} from './audioAiError';
import { axiosGet, axiosPost } from './axios';
import { loadBlobAsync } from './loadBlob';
import { uploadFile } from '../store/upload/actions';
import { TokenContext } from '../context/TokenProvider';

describe('useAudioAi', () => {
  it('reports an error when the AI request is skipped because the app is offline', async () => {
    mockGetGlobal.mockImplementation(() => true);
    const cb = jest.fn();
    const { result } = renderHook(() => useAudioAi());

    await act(async () => {
      await result.current.requestAudioAi({
        func: AudioAiFunc.noiseRemoval,
        cancelRef: { current: false },
        file: new File(['x'], 'a.wav', { type: 'audio/wav' }),
        payload: { fileUrl: 'a.wav' },
        cb,
      });
    });

    expect(cb).toHaveBeenCalledTimes(1);
    const error = cb.mock.calls[0][0];
    expect(error).toBeInstanceOf(AudioAiError);
    expect((error as AudioAiError).code).toBe(AudioAiErrorCode.offline);
  });

  it('reports an error when the AI request is skipped because there is no token', async () => {
    mockGetGlobal.mockImplementation((key: string) => key === 'connected');
    const cb = jest.fn();
    const { result } = renderHook(() => useAudioAi());

    await act(async () => {
      await result.current.requestAudioAi({
        func: AudioAiFunc.noiseRemoval,
        cancelRef: { current: false },
        file: new File(['x'], 'a.wav', { type: 'audio/wav' }),
        payload: { fileUrl: 'a.wav' },
        cb,
      });
    });

    expect(axiosGet).not.toHaveBeenCalled();
    expect(cb).toHaveBeenCalledTimes(1);
    const error = cb.mock.calls[0][0];
    expect(error).toBeInstanceOf(AudioAiError);
    expect((error as AudioAiError).code).toBe(AudioAiErrorCode.noToken);
  });

  it('posts the caller payload to the fromfile endpoint after uploading', async () => {
    mockGetGlobal.mockImplementation((key: string) => key === 'connected');
    jest.mocked(axiosGet).mockResolvedValueOnce('https://signed.example/put');
    jest
      .mocked(uploadFile)
      .mockResolvedValueOnce({ statusNum: 0, statusText: '' });
    jest
      .mocked(axiosPost)
      .mockResolvedValueOnce({ status: 200, data: 'task1' });
    const token = { state: { accessToken: 'tok' } } as unknown as ContextType<
      typeof TokenContext
    >;
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(TokenContext.Provider, { value: token }, children);
    const { result } = renderHook(() => useAudioAi(), { wrapper });
    const payload = { fileUrl: 'a.wav', replacements: '[]' };

    await act(async () => {
      await result.current.requestAudioAi({
        func: AudioAiFunc.infillingReplace,
        cancelRef: { current: false },
        file: new File(['x'], 'a.wav', { type: 'audio/wav' }),
        payload,
        cb: jest.fn(),
      });
    });

    await waitFor(() =>
      expect(axiosPost).toHaveBeenCalledWith('aero/infilling/fromfile', payload)
    );
  });

  it('tells the caller the job id once the server accepts the job', async () => {
    mockGetGlobal.mockImplementation((key: string) => key === 'connected');
    jest.mocked(axiosGet).mockResolvedValueOnce('https://signed.example/put');
    jest
      .mocked(uploadFile)
      .mockResolvedValueOnce({ statusNum: 0, statusText: '' });
    jest
      .mocked(axiosPost)
      .mockResolvedValueOnce({ status: 200, data: 'task1' });
    const token = { state: { accessToken: 'tok' } } as unknown as ContextType<
      typeof TokenContext
    >;
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(TokenContext.Provider, { value: token }, children);
    const { result } = renderHook(() => useAudioAi(), { wrapper });
    const onStarted = jest.fn<(taskId: string) => void>();

    await act(async () => {
      await result.current.requestAudioAi({
        func: AudioAiFunc.infillingReplace,
        cancelRef: { current: false },
        file: new File(['x'], 'a.wav', { type: 'audio/wav' }),
        payload: { fileUrl: 'a.wav' },
        cb: jest.fn(),
        onStarted,
      });
    });

    await waitFor(() => expect(onStarted).toHaveBeenCalledWith('task1'));
  });

  describe('resumeAudioAi', () => {
    beforeEach(() => {
      jest.useFakeTimers();
      mockGetGlobal.mockImplementation((key: string) => key === 'connected');
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('checks on a job started earlier and returns its result', async () => {
      jest
        .mocked(axiosGet)
        .mockResolvedValueOnce({ message: 'https://s3.example/task1.wav' });
      jest.mocked(loadBlobAsync).mockResolvedValueOnce(new Blob(['done']));
      const cb = jest.fn();
      const { result } = renderHook(() => useAudioAi());

      act(() =>
        result.current.resumeAudioAi({
          func: AudioAiFunc.infillingReplace,
          cancelRef: { current: false },
          cb,
          taskId: 'task1',
          startedAt: Date.now(),
        })
      );
      await act(async () => {
        await jest.advanceTimersByTimeAsync(10000);
      });

      await waitFor(() => expect(cb).toHaveBeenCalled());
      expect(axiosGet).toHaveBeenCalledWith('aero/infilling/s3/task1');
      const file = cb.mock.calls[0][0] as File;
      expect(file).toBeInstanceOf(File);
      expect(file.name).toBe('task1.wav');
    });

    it('returns a result that finished more than the time limit ago', async () => {
      jest
        .mocked(axiosGet)
        .mockResolvedValueOnce({ message: 'https://s3.example/task1.wav' });
      jest.mocked(loadBlobAsync).mockResolvedValueOnce(new Blob(['done']));
      const cb = jest.fn();
      const { result } = renderHook(() => useAudioAi());

      await act(async () =>
        result.current.resumeAudioAi({
          func: AudioAiFunc.infillingReplace,
          cancelRef: { current: false },
          cb,
          taskId: 'task1',
          startedAt: Date.now() - S3_POLL_MAX_WAIT_MS - 1,
        })
      );

      expect(cb).toHaveBeenCalledWith(expect.any(File));
    });

    it('checks again after the connection drops', async () => {
      jest
        .mocked(axiosGet)
        .mockRejectedValueOnce(new Error('Network Error'))
        .mockResolvedValueOnce({ message: 'https://s3.example/task1.wav' });
      jest.mocked(loadBlobAsync).mockResolvedValueOnce(new Blob(['done']));
      const cb = jest.fn();
      const { result } = renderHook(() => useAudioAi());

      await act(async () =>
        result.current.resumeAudioAi({
          func: AudioAiFunc.infillingReplace,
          cancelRef: { current: false },
          cb,
          taskId: 'task1',
          startedAt: Date.now(),
        })
      );
      expect(cb).not.toHaveBeenCalled();

      await act(async () => {
        await jest.advanceTimersByTimeAsync(10000);
      });

      expect(cb).toHaveBeenCalledTimes(1);
      expect(cb).toHaveBeenCalledWith(expect.any(File));
    });

    it('times out a job with no result that started more than the time limit ago', async () => {
      jest.mocked(axiosGet).mockResolvedValueOnce({ message: '' });
      const cb = jest.fn();
      const { result } = renderHook(() => useAudioAi());

      act(() =>
        result.current.resumeAudioAi({
          func: AudioAiFunc.infillingReplace,
          cancelRef: { current: false },
          cb,
          taskId: 'task1',
          startedAt: Date.now() - S3_POLL_MAX_WAIT_MS - 1,
        })
      );
      await act(async () => {
        await jest.advanceTimersByTimeAsync(10000);
      });

      expect(cb).toHaveBeenCalledWith(expect.any(AudioAiTimeoutError));
    });
  });
});
