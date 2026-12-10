import { jest, describe, it, expect } from '@jest/globals';
import { renderHook, act } from '@testing-library/react';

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
  axiosPostFile: jest.fn(),
  axiosSendSignedUrl: jest.fn(),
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

import { AudioAiFunc, useAudioAi } from './useAudioAi';
import {
  AudioAiError,
  AudioAiErrorCode,
  AudioAiTaskError,
} from './audioAiError';
import { AxiosError } from 'axios';
import { axiosGet, axiosSendSignedUrl } from './axios';
import { uploadFile } from '../store/upload/actions';
import { TokenContext } from '../context/TokenProvider';
import type { AeroAudioTaskStatus } from './aeroAudioTaskPoll';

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
        cb,
      });
    });

    expect(axiosGet).not.toHaveBeenCalled();
    expect(cb).toHaveBeenCalledTimes(1);
    const error = cb.mock.calls[0][0];
    expect(error).toBeInstanceOf(AudioAiError);
    expect((error as AudioAiError).code).toBe(AudioAiErrorCode.noToken);
  });

  describe('polling', () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <TokenContext.Provider
        value={{ state: { accessToken: 'token' } } as never}
      >
        {children}
      </TokenContext.Provider>
    );

    const start = async (
      onStatus: (status: AeroAudioTaskStatus) => void,
      cb: (file: File | Error) => void
    ) => {
      mockGetGlobal.mockImplementation((key: string) => key === 'connected');
      const get = axiosGet as jest.Mock<typeof axiosGet>;
      get.mockReset();
      get.mockResolvedValueOnce('https://s3/put');
      (
        uploadFile as unknown as jest.Mock<() => Promise<unknown>>
      ).mockResolvedValue({ statusNum: 0 });
      (
        axiosSendSignedUrl as unknown as jest.Mock<() => Promise<unknown>>
      ).mockResolvedValue({
        status: 200,
        data: 'task1',
      });
      const { result } = renderHook(() => useAudioAi(), { wrapper });
      await act(async () => {
        await result.current.requestAudioAi({
          func: AudioAiFunc.noiseRemoval,
          cancelRef: { current: false },
          file: new File(['x'], 'a.wav', { type: 'audio/wav' }),
          cb,
          onStatus,
        });
      });
      return get;
    };

    const tick = async () => {
      await act(async () => {
        jest.advanceTimersByTime(10000);
        await Promise.resolve();
      });
    };

    it('reports the task state and progress while it runs', async () => {
      jest.useFakeTimers();
      try {
        const onStatus = jest.fn<(s: AeroAudioTaskStatus) => void>();
        const cb = jest.fn<(f: File | Error) => void>();
        const get = await start(onStatus, cb);
        get.mockResolvedValueOnce({
          taskId: 'task1',
          state: 'STARTED',
          progress: { completed: 0, total: 1 },
          error: null,
          message: null,
        });
        await tick();

        expect(get).toHaveBeenLastCalledWith('aero/noiseremoval/s3/task1');
        expect(onStatus).toHaveBeenCalledWith(
          expect.objectContaining({
            state: 'STARTED',
            progress: { completed: 0, total: 1 },
          })
        );
        expect(cb).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it('keeps polling and reports busy when the status check is unavailable', async () => {
      jest.useFakeTimers();
      try {
        const onStatus = jest.fn<(s: AeroAudioTaskStatus) => void>();
        const cb = jest.fn<(f: File | Error) => void>();
        const get = await start(onStatus, cb);
        get.mockRejectedValueOnce(
          new AxiosError(
            'unavailable',
            'ERR_BAD_RESPONSE',
            undefined,
            undefined,
            {
              status: 503,
              data: { code: 'SERVICE_UNAVAILABLE', message: 'retry' },
            } as never
          )
        );
        await tick();

        expect(onStatus).toHaveBeenCalledWith({ state: 'BUSY' });
        expect(cb).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it('fails the request when the task failed', async () => {
      jest.useFakeTimers();
      try {
        const onStatus = jest.fn<(s: AeroAudioTaskStatus) => void>();
        const cb = jest.fn<(f: File | Error) => void>();
        const get = await start(onStatus, cb);
        get.mockResolvedValueOnce({ state: 'FAILURE', error: 'bad audio' });
        await tick();

        expect(cb).toHaveBeenCalledTimes(1);
        const error = cb.mock.calls[0][0] as AudioAiTaskError;
        expect(error).toBeInstanceOf(AudioAiTaskError);
        expect(error.code).toBe('TASK_FAILED');
        expect(error.message).toBe('bad audio');
      } finally {
        jest.useRealTimers();
      }
    });
  });
});
