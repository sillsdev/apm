import { act, renderHook } from '@testing-library/react';

const mockShowMessage = jest.fn();
const mockWsHandlers: Record<string, (...args: unknown[]) => void> = {};
const mockWs = {
  on: jest.fn((event: string, handler: (...args: unknown[]) => void) => {
    mockWsHandlers[event] = handler;
  }),
  isPlaying: jest.fn(() => false),
  play: jest.fn(),
  pause: jest.fn(),
  unAll: jest.fn(),
  stop: jest.fn(),
  destroy: jest.fn(),
  getCurrentTime: jest.fn(() => 0),
};
const mockRegionFns: Record<string, jest.Mock> = {};
let mockIsMobile = false;

jest.mock('@wavesurfer/react', () => ({
  useWavesurfer: () => ({
    wavesurfer: mockWs,
    isPlaying: false,
    currentTime: 0,
  }),
}));
jest.mock('wavesurfer.js', () => ({ __esModule: true, default: {} }));
jest.mock('wavesurfer.js/dist/plugins/timeline', () => ({
  __esModule: true,
  default: { create: () => ({}) },
}));
jest.mock('wavesurfer.js/dist/plugins/zoom', () => ({
  __esModule: true,
  default: { create: () => ({}) },
}));
jest.mock('wavesurfer.js/dist/plugins/regions', () => ({
  __esModule: true,
  default: { create: () => ({ unAll: jest.fn() }) },
}));
jest.mock('./useWavesurferRegions', () => ({
  parseRegions: jest.fn(),
  useWaveSurferRegions: () =>
    new Proxy(
      {},
      {
        get: (_target, key: string) => {
          mockRegionFns[key] = mockRegionFns[key] ?? jest.fn();
          return mockRegionFns[key];
        },
      }
    ),
}));
jest.mock('../utils', () => ({
  NamedRegions: {},
  useMobile: () => ({ isMobile: mockIsMobile }),
}));
jest.mock('../context/useGlobal', () => ({
  useGlobal: () => [undefined, jest.fn()],
}));
jest.mock('../components/WSAudioPlayerZoom', () => ({ maxZoom: 10 }));
jest.mock('../utils/logErrorService', () => ({
  logError: jest.fn(),
  Severity: { error: 'error' },
}));
jest.mock('../hoc/useSnackBar', () => ({
  useSnackBar: () => ({ showMessage: mockShowMessage }),
}));
jest.mock('../selector', () => ({ wsAudioPlayerSelector: jest.fn() }));
jest.mock('react-redux', () => ({
  useSelector: () => ({ playingInProgress: 'Playing in progress' }),
  shallowEqual: jest.fn(),
}));

import { useWaveSurfer } from './useWaveSurfer';

/** Renders the hook with a waveform container holding a stand-in for wavesurfer's own element. */
const renderPlayer = () => {
  const containerEl = document.createElement('div');
  const wavesurferEl = document.createElement('div');
  containerEl.appendChild(wavesurferEl);
  document.body.appendChild(containerEl);
  const wavesurferDblClick = jest.fn();
  wavesurferEl.addEventListener('dblclick', wavesurferDblClick);
  const { result } = renderHook(() =>
    useWaveSurfer(
      undefined,
      { current: containerEl },
      jest.fn(),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      200
    )
  );
  return { result, wavesurferEl, wavesurferDblClick };
};

const doubleTap = () => {
  act(() => {
    mockWsHandlers.click?.();
    mockWsHandlers.click?.();
  });
};

describe('useWaveSurfer segment gestures while playing (TT-7969)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsMobile = false;
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('ignores a waveform double-click and shows "Playing in progress" while playing', () => {
    const { result, wavesurferEl, wavesurferDblClick } = renderPlayer();
    act(() => {
      result.current.wsPlay();
    });

    wavesurferEl.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));

    expect(wavesurferDblClick).not.toHaveBeenCalled();
    expect(mockShowMessage).toHaveBeenCalledWith('Playing in progress');
  });

  it('lets a waveform double-click through when stopped', () => {
    const { wavesurferEl, wavesurferDblClick } = renderPlayer();

    wavesurferEl.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));

    expect(wavesurferDblClick).toHaveBeenCalledTimes(1);
    expect(mockShowMessage).not.toHaveBeenCalled();
  });

  it('adds no boundary on a mobile double-tap while playing', () => {
    mockIsMobile = true;
    const { result } = renderPlayer();
    act(() => {
      result.current.wsPlay();
    });

    doubleTap();

    expect(mockRegionFns.wsAddRegion).not.toHaveBeenCalled();
    expect(mockShowMessage).toHaveBeenCalledWith('Playing in progress');
  });

  it('adds a boundary on a mobile double-tap when stopped', () => {
    mockIsMobile = true;
    renderPlayer();

    doubleTap();

    expect(mockRegionFns.wsAddRegion).toHaveBeenCalledTimes(1);
    expect(mockShowMessage).not.toHaveBeenCalled();
  });
});
