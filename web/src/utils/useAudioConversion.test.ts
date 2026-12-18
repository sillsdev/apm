import { act, renderHook } from '@testing-library/react';

const mockShowMessage = jest.fn();
jest.mock('../hoc/SnackBar', () => ({
  AlertSeverity: { Error: 'error' },
  useSnackBar: () => ({ showMessage: mockShowMessage }),
}));
jest.mock('react-redux', () => ({
  useSelector: () => ({
    normalizeFail: 'Normalize failed: {0}',
    tooQuiet: 'The audio is too quiet.',
  }),
  shallowEqual: jest.fn(),
}));
jest.mock('../selector', () => ({
  sharedSelector: jest.fn(),
  wsAudioPlayerSelector: jest.fn(),
}));
jest.mock('../context/useGlobal', () => ({
  useGlobal: () => ['reporter', jest.fn()],
}));
const mockLogError = jest.fn();
jest.mock('./logErrorService', () => ({
  Severity: { info: 'info', error: 'error' },
  logError: (...args: unknown[]) => mockLogError(...args),
}));
jest.mock('./useAudioAi', () => ({
  AudioAiFunc: {},
  S3_POLL_MAX_WAIT_MS: 1000,
  useAudioAi: () => ({ requestAudioAi: jest.fn() }),
}));
jest.mock('../crud/useVoiceUrl', () => ({ useVoiceUrl: () => jest.fn() }));
jest.mock('./useCheckOnline', () => ({ useCheckOnline: () => jest.fn() }));
jest.mock('../control/estimateAiTime', () => ({
  estimateAiSeconds: jest.fn(),
  recordAiSample: jest.fn(),
}));
const mockNormalizeAudio = jest.fn();
jest.mock('./audioUtils', () => ({
  clipAudio: jest.fn(),
  replaceAudioSegment: jest.fn(),
  normalizeAudio: (...args: unknown[]) => mockNormalizeAudio(...args),
}));

import { useAudioConversion } from './useAudioConversion';

const audio = new Blob(['audio']);

const normalize = async () => {
  const { result } = renderHook(() => useAudioConversion());
  let out: Blob | undefined;
  await act(async () => {
    out = await result.current.normalize(audio, { start: 0, end: 1 });
  });
  return out;
};

describe('useAudioConversion normalize (TT-7901)', () => {
  beforeEach(() => {
    mockShowMessage.mockClear();
    mockLogError.mockClear();
  });

  it('reports a failure to the user and to Bugsnag', async () => {
    const failure = new Error('decode failed');
    mockNormalizeAudio.mockRejectedValueOnce(failure);

    await expect(normalize()).resolves.toBeUndefined();

    expect(mockShowMessage).toHaveBeenCalledWith(
      'Normalize failed: decode failed',
      'error'
    );
    expect(mockLogError).toHaveBeenCalledWith('error', 'reporter', failure);
  });

  it('tells the user audio is too quiet, and logs only a breadcrumb', async () => {
    mockNormalizeAudio.mockResolvedValueOnce(undefined);

    await expect(normalize()).resolves.toBeUndefined();

    expect(mockShowMessage).toHaveBeenCalledWith(
      'Normalize failed: The audio is too quiet.',
      'error'
    );
    expect(mockLogError).toHaveBeenCalledWith(
      'info',
      'reporter',
      expect.anything()
    );
    expect(mockLogError).not.toHaveBeenCalledWith(
      'error',
      expect.anything(),
      expect.anything()
    );
  });
});
