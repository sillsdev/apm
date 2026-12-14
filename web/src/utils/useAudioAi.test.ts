import { jest, describe, it, expect } from '@jest/globals';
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

import { AudioAiFunc, useAudioAi } from './useAudioAi';
import { AudioAiError, AudioAiErrorCode } from './audioAiError';
import { axiosGet, axiosPost } from './axios';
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
});
