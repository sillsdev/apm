import { act, renderHook } from '@testing-library/react';
import { audioManager, useIsAudioPlaying } from './audioManager';
import { useLazyAudio } from './useLazyAudio';
import { LazyAudioStatus } from './lazyAudioStatus';
import type { TimeRange } from '../control/formatTime';

// The blob fetch is the network boundary: tests decide when (and whether) it
// completes, and see which media ids were requested.
const mockFetchBlob = jest.fn();
let mockBlobState = { id: '', blobStat: 0, blob: new Blob() };
jest.mock('../crud/useFetchMediaBlob', () => ({
  BlobStatus: { IDLE: 0, PENDING: 1, RESET: 2, FETCHED: 3, ERROR: 4 },
  useFetchMediaBlob: () => [mockBlobState, mockFetchBlob],
}));
const FETCHED = 3;
const ERROR = 4;

const mockShowMessage = jest.fn();
jest.mock('../hoc/SnackBar', () => ({
  useSnackBar: () => ({ showMessage: mockShowMessage }),
}));
jest.mock('../context/useGlobal', () => ({
  useGlobal: () => [undefined],
}));
jest.mock('react-redux', () => ({
  useSelector: () => ({ mediaError: 'Media error' }),
  shallowEqual: jest.fn(),
}));
jest.mock('../selector', () => ({ sharedSelector: jest.fn() }));
const mockLogError = jest.fn();
jest.mock('./logErrorService', () => ({
  __esModule: true,
  default: (...args: unknown[]) => mockLogError(...args),
  Severity: { error: 1, info: 0, retry: 2 },
}));

// jsdom has no media playback: play/pause just flip `paused` and fire the
// events a browser would.
let audios: HTMLAudioElement[] = [];
const fire = (el: HTMLMediaElement, type: string) =>
  act(() => {
    el.dispatchEvent(new Event(type));
  });
const setDuration = (el: HTMLMediaElement, duration: number) => {
  Object.defineProperty(el, 'duration', {
    configurable: true,
    get: () => duration,
  });
  fire(el, 'durationchange');
};
const playTo = (el: HTMLMediaElement, time: number) => {
  el.currentTime = time;
  fire(el, 'timeupdate');
};

beforeAll(() => {
  URL.createObjectURL = jest.fn(() => 'blob:clip');
  URL.revokeObjectURL = jest.fn();
});

beforeEach(() => {
  audios = [];
  mockFetchBlob.mockReset();
  mockShowMessage.mockReset();
  mockLogError.mockReset();
  mockBlobState = { id: '', blobStat: 0, blob: new Blob() };
  jest.spyOn(window, 'Audio').mockImplementation((src?: string) => {
    const el = document.createElement('audio');
    if (src) el.src = src;
    let paused = true;
    Object.defineProperty(el, 'paused', { get: () => paused });
    el.play = jest.fn(() => {
      paused = false;
      el.dispatchEvent(new Event('play'));
      return Promise.resolve();
    });
    el.pause = jest.fn(() => {
      if (paused) return;
      paused = true;
      el.dispatchEvent(new Event('pause'));
    });
    el.load = jest.fn(); // jsdom doesn't implement load()
    audios.push(el);
    return el;
  });
});

afterEach(() => {
  audioManager.stop();
  jest.restoreAllMocks();
});

type Props = { mediaId: string; clip?: TimeRange; playbackRate?: number };
const renderPlayer = (props: Props, onFinish = jest.fn()) =>
  renderHook((p: Props) => useLazyAudio({ ...p, onFinish }), {
    initialProps: props,
  });

/** Completes the pending blob fetch for `id`. */
const deliver = (
  rerender: (p: Props) => void,
  props: Props,
  id = props.mediaId
) => {
  mockBlobState = { id, blobStat: FETCHED, blob: new Blob(['x']) };
  rerender({ ...props });
};

/** Renders a clip, presses play and completes the fetch: it is playing. */
const renderPlaying = (props: Props, onFinish = jest.fn()) => {
  const player = renderPlayer(props, onFinish);
  act(() => player.result.current.play());
  deliver(player.rerender, props);
  return player;
};

describe('useLazyAudio', () => {
  it('fetches nothing until play is requested', () => {
    renderPlayer({ mediaId: 'm1' });

    expect(mockFetchBlob).not.toHaveBeenCalled();
    expect(audios[0].getAttribute('src')).toBeNull();
  });

  it('fetches on the first play, shows loading, then plays once fetched', () => {
    const props = { mediaId: 'm1' };
    const { result, rerender } = renderPlayer(props);

    act(() => result.current.play());
    expect(mockFetchBlob).toHaveBeenCalledWith('m1');
    expect(result.current.status).toBe(LazyAudioStatus.Loading);

    deliver(rerender, props);

    expect(result.current.status).not.toBe(LazyAudioStatus.Loading);
    expect(audios).toHaveLength(1);
    expect(audios[0].play).toHaveBeenCalled();
    expect(result.current.status).toBe(LazyAudioStatus.Playing);
  });

  it('starting one clip pauses another (audioManager)', () => {
    const a = renderPlaying({ mediaId: 'a' });
    const elA = audios[0];
    expect(a.result.current.status).toBe(LazyAudioStatus.Playing);

    const b = renderPlaying({ mediaId: 'b' });

    expect(elA.pause).toHaveBeenCalled();
    expect(a.result.current.status).not.toBe(LazyAudioStatus.Playing);
    expect(b.result.current.status).toBe(LazyAudioStatus.Playing);
  });

  it('starts at the clip start and stops (rewinding) at its end', () => {
    const onFinish = jest.fn();
    const props = { mediaId: 'm1', clip: { start: 10, end: 20 } };
    const { result, rerender } = renderPlayer(props, onFinish);
    act(() => result.current.play());
    deliver(rerender, props);
    const el = audios[0];
    expect(el.currentTime).toBe(10);

    playTo(el, 15);
    expect(result.current.position).toBe(5);
    expect(result.current.length).toBe(10);
    expect(onFinish).not.toHaveBeenCalled();

    playTo(el, 20.1);
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(result.current.status).not.toBe(LazyAudioStatus.Playing);
    expect(el.currentTime).toBe(10);
  });

  // e.g. a resource's segment edited while its card stays mounted.
  it('a new clip reuses the loaded source, stopped at the new start', () => {
    const onFinish = jest.fn();
    const props: Props = { mediaId: 'm1' };
    const { result, rerender } = renderPlayer(props, onFinish);
    act(() => result.current.play());
    deliver(rerender, props);
    setDuration(audios[0], 300);
    expect(result.current.length).toBe(300);
    expect(result.current.status).toBe(LazyAudioStatus.Playing);

    rerender({ mediaId: 'm1', clip: { start: 10, end: 20 } });
    expect(audios).toHaveLength(1);
    expect(mockFetchBlob).toHaveBeenCalledTimes(1);
    const el = audios[0];
    expect(el.pause).toHaveBeenCalled();
    expect(el.getAttribute('src')).toBe('blob:clip');
    expect(el.load).not.toHaveBeenCalled();
    expect(result.current.status).not.toBe(LazyAudioStatus.Playing);
    expect(result.current.length).toBe(10);
    expect(el.currentTime).toBe(10);

    act(() => result.current.play());
    playTo(el, 20.1);
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(el.currentTime).toBe(10);
  });

  it('pause keeps the position and play resumes from it', () => {
    const { result } = renderPlaying({ mediaId: 'm1' });
    const el = audios[0];
    setDuration(el, 60);
    playTo(el, 12);

    act(() => result.current.toggle());
    expect(result.current.status).not.toBe(LazyAudioStatus.Playing);
    act(() => result.current.toggle());

    expect(result.current.status).toBe(LazyAudioStatus.Playing);
    expect(el.currentTime).toBe(12);
  });

  it('seek moves the playhead relative to the clip start', () => {
    const props = { mediaId: 'm1', clip: { start: 5, end: 50 } };
    const { result, rerender } = renderPlayer(props);
    act(() => result.current.play());
    deliver(rerender, props);

    act(() => result.current.seek(7));

    expect(audios[0].currentTime).toBe(12);
    expect(result.current.position).toBe(7);
  });

  // Devin (PR #887): a clip's length is known before it loads, so its slider can
  // be dragged before the first play. The seek lands on the empty element
  // (browsers keep it as the default playback start position) and must not be
  // rewound when playback starts.
  it('plays at the requested speed, including after the media loads', () => {
    const props = { mediaId: 'm1', playbackRate: 1.5 };
    const { rerender } = renderPlaying(props);
    expect(audios[0].playbackRate).toBe(1.5);

    rerender({ ...props, playbackRate: 0.75 });

    expect(audios[0].playbackRate).toBe(0.75);
    expect(audios[0].defaultPlaybackRate).toBe(0.75);
  });

  it('a seek before the first play is where playback starts', () => {
    const props = { mediaId: 'm1', clip: { start: 10, end: 20 } };
    const { result, rerender } = renderPlayer(props);
    expect(result.current.length).toBe(10);

    act(() => result.current.seek(5));
    expect(result.current.position).toBe(5);

    act(() => result.current.play());
    deliver(rerender, props);

    const el = audios[0];
    expect(el.play).toHaveBeenCalled();
    expect(el.currentTime).toBe(15);
    expect(result.current.position).toBe(5);
  });

  it('a new media id drops the old element and starts over', () => {
    const { result, rerender } = renderPlaying({ mediaId: 'm1' });
    const old = audios[0];
    mockFetchBlob.mockClear();

    rerender({ mediaId: 'm2' });

    expect(old.pause).toHaveBeenCalled();
    expect(old.getAttribute('src')).toBeNull();
    // Removing src alone leaves the old resource loaded; load() unloads it.
    expect(old.load).toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalled();
    expect(result.current.status).toBe(LazyAudioStatus.Idle);
    // Nothing is fetched for the new media until it is played.
    expect(mockFetchBlob).not.toHaveBeenCalled();
    act(() => result.current.play());
    expect(mockFetchBlob).toHaveBeenCalledWith('m2');
  });

  it('releases audioManager when unmounted mid-play', () => {
    const { unmount } = renderPlaying({ mediaId: 'm1' });

    unmount();

    expect(audios[0].pause).toHaveBeenCalled();
  });

  // Devin (PR #887): a clip whose download was still running when recording
  // started began playing into the recording once it arrived.
  it('does not start a pending clip if other audio was paused meanwhile', () => {
    const props = { mediaId: 'm1' };
    const { result, rerender } = renderPlayer(props);
    act(() => result.current.play());

    act(() => audioManager.pause()); // e.g. recording starts
    deliver(rerender, props);

    expect(audios[0].play).not.toHaveBeenCalled();
    expect(result.current.status).toBe(LazyAudioStatus.Idle);
  });

  it('stops other audio on the tap, before the download finishes', () => {
    const other = { play: jest.fn(), pause: jest.fn(), stop: jest.fn() };
    act(() => audioManager.play(other));
    const { result } = renderPlayer({ mediaId: 'm1' });

    act(() => result.current.play());

    expect(other.pause).toHaveBeenCalled();
    expect(result.current.status).toBe(LazyAudioStatus.Loading);
  });

  it('does not start a pending clip once another player has started', () => {
    const props = { mediaId: 'm1' };
    const { result, rerender } = renderPlayer(props);
    act(() => result.current.play());

    act(() =>
      audioManager.play({ play: jest.fn(), pause: jest.fn(), stop: jest.fn() })
    );
    deliver(rerender, props);

    expect(audios[0].play).not.toHaveBeenCalled();
  });

  it('a second tap while loading cancels the play', () => {
    const props = { mediaId: 'm1' };
    const { result, rerender } = renderPlayer(props);
    act(() => result.current.toggle());
    act(() => result.current.toggle());
    deliver(rerender, props);

    expect(audios[0].play).not.toHaveBeenCalled();
    expect(result.current.status).not.toBe(LazyAudioStatus.Playing);
  });

  it('releases a pending tap when the download fails', () => {
    const anyPlaying = renderHook(() => useIsAudioPlaying());
    const props = { mediaId: 'm1' };
    const { result, rerender } = renderPlayer(props);
    act(() => result.current.play());
    expect(anyPlaying.result.current).toBe(true);

    mockBlobState = { id: 'm1', blobStat: ERROR, blob: new Blob() };
    rerender({ ...props });

    expect(anyPlaying.result.current).toBe(false);
  });

  it('reports a failed download, and play asks for it again', () => {
    const props = { mediaId: 'm1' };
    const { result, rerender } = renderPlayer(props);
    act(() => result.current.play());
    mockBlobState = { id: 'm1', blobStat: ERROR, blob: new Blob() };
    rerender({ ...props });

    expect(result.current.status).not.toBe(LazyAudioStatus.Loading);
    expect(mockLogError).toHaveBeenCalled();
    expect(mockShowMessage).toHaveBeenCalledWith('Media error');

    act(() => result.current.play());
    expect(mockFetchBlob).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe(LazyAudioStatus.Loading);
  });

  it('reports media the browser cannot play', async () => {
    const props = { mediaId: 'm1' };
    const { result, rerender } = renderPlayer(props);
    act(() => result.current.play());
    // The element exists from mount, so make its own play() reject.
    (audios[0].play as jest.Mock).mockImplementationOnce(() =>
      Promise.reject(new DOMException('bad file', 'NotSupportedError'))
    );

    await act(async () => deliver(rerender, props));

    expect(mockLogError).toHaveBeenCalled();
    expect(mockShowMessage).toHaveBeenCalledWith('Media error');
    expect(result.current.status).not.toBe(LazyAudioStatus.Playing);
  });

  // WebM isn't supported (TT-7899); an unknown duration just leaves the length
  // unknown rather than breaking playback.
  it('ignores a non-finite duration', () => {
    const { result } = renderPlaying({ mediaId: 'm1' });
    const el = audios[0];

    setDuration(el, Infinity);
    expect(result.current.length).toBe(0);
    expect(result.current.status).toBe(LazyAudioStatus.Playing);

    setDuration(el, 42);
    expect(result.current.length).toBe(42);
  });
});
