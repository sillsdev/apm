import { createRef } from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from '@mui/material';
import { createAppTheme } from '../theme';

type Handler = (...args: any[]) => void;

// Wavesurfer needs a real audio stack.
let mockListeners: Record<string, Handler[]> = {};
const mockFire = (evt: string) =>
  (mockListeners[evt] ?? []).forEach((cb) => cb());
const mockWs = {
  on: jest.fn((evt: string, cb: Handler) => {
    (mockListeners[evt] ||= []).push(cb);
    // The decode listener re-subscribes when its inputs change.
    return () => {
      mockListeners[evt] = (mockListeners[evt] ?? []).filter((h) => h !== cb);
    };
  }),
  once: jest.fn(),
  play: jest.fn(() => mockFire('play')),
  pause: jest.fn(() => mockFire('pause')),
  stop: jest.fn(),
  setTime: jest.fn(),
  setOptions: jest.fn(),
  load: jest.fn(),
  empty: jest.fn(),
  zoom: jest.fn(),
  destroy: jest.fn(),
  registerPlugin: jest.fn(),
  isPlaying: jest.fn(() => false),
  getDuration: jest.fn(() => 10),
  getDecodedData: jest.fn(() => ({ numberOfChannels: 1 })),
  getCurrentTime: jest.fn(() => 0),
  getMediaElement: jest.fn(() => ({ load: jest.fn() })),
  getWrapper: jest.fn(() => ({
    getBoundingClientRect: () => ({ width: 100 }),
  })),
  options: { minPxPerSec: 0 },
};
const mockRegions = {
  on: jest.fn(),
  getRegions: jest.fn(() => []),
  addRegion: jest.fn(),
  enableDragSelection: jest.fn(() => () => {}),
};
const mockSpliceAudio = jest.fn();
const mockClipAudio = jest.fn();
const mockSetClip = jest.fn();
const mockInsertSilenceAudio = jest.fn();
const mockStartRecording = jest.fn();
const mockStopRecording = jest.fn(() => Promise.resolve());
// Stable reference: the player's mic effect depends on this function.
const mockGetMic = jest.fn(() => Promise.resolve({ stream: {} }));

jest.mock('wavesurfer.js', () => ({
  __esModule: true,
  default: { create: () => mockWs },
}));
jest.mock('wavesurfer.js/dist/plugins/regions', () => ({
  __esModule: true,
  default: { create: () => mockRegions },
}));
jest.mock('wavesurfer.js/dist/plugins/zoom', () => ({
  __esModule: true,
  default: { create: jest.fn() },
}));
jest.mock('wavesurfer.js/dist/plugins/minimap', () => ({
  __esModule: true,
  default: { create: jest.fn() },
}));
jest.mock('../crud/waveformRenderer', () => ({
  createWaveformRenderer: jest.fn(),
  disableProgressSplit: jest.fn(),
}));
jest.mock('../utils/audioUtils', () => ({
  spliceAudio: (...args: unknown[]) => mockSpliceAudio(...args),
  clipAudio: (...args: unknown[]) => mockClipAudio(...args),
  insertSilenceAudio: (...args: unknown[]) => mockInsertSilenceAudio(...args),
  clampSelectionToHighlights: jest.fn(),
}));
jest.mock('../utils/useRecorder', () => ({
  useRecorder: () => ({
    startRecording: mockStartRecording,
    stopRecording: mockStopRecording,
  }),
}));
jest.mock('../crud/useUserMedia', () => ({
  useUserMedia: () => mockGetMic,
  CaptureAcquireSupersededError: jest.requireActual<
    typeof import('../crud/useUserMedia')
  >('../crud/useUserMedia').CaptureAcquireSupersededError,
}));
const mockShowMessage = jest.fn();
jest.mock('../hoc/SnackBar', () => ({
  AlertSeverity: { Error: 'error' },
  useSnackBar: () => ({ showMessage: mockShowMessage }),
}));
const mockLogError = jest.fn();
jest.mock('../utils/logErrorService', () => ({
  __esModule: true,
  Severity: { error: 'error', info: 'info' },
  logError: (...args: unknown[]) => mockLogError(...args),
  default: (...args: unknown[]) => mockLogError(...args),
}));
const mockPassage = { isBoldWorkflow: false, recording: false };
jest.mock('../context/usePassageDetailContext', () => ({
  __esModule: true,
  default: () => ({
    recording: mockPassage.recording,
    setRecording: jest.fn(),
    isBoldWorkflow: mockPassage.isBoldWorkflow,
    currentstep: 'step1',
  }),
}));
// The Record step's "save as uncompressed WAV" setting.
const mockStep = { saveAsWav: false };
jest.mock('../crud/useStepTool', () => ({
  useStepTool: () => ({ tool: 'record', settings: '' }),
}));
jest.mock('../crud/useWavRecorder', () => ({
  parseRecordSaveAsWav: () => mockStep.saveAsWav,
}));
jest.mock('../utils/typeLimit', () => ({ typeLimit: () => 2 }));
const mockGlobals = { offline: true };
jest.mock('../context/useGlobal', () => ({
  useGlobal: (key: keyof typeof mockGlobals) => [mockGlobals[key], jest.fn()],
}));
// The team's Experimental Features (Team Settings).
let mockFeatures: Record<string, boolean> | undefined;
jest.mock('../crud/useOrgFeatures', () => ({
  useOrgFeatures: () => mockFeatures,
}));
jest.mock('../utils/useAudioConversion', () => ({
  useAudioConversion: () => ({
    progress: undefined,
    suppressNoise: jest.fn(),
    convertVoice: jest.fn(),
    normalize: jest.fn(),
    cancel: jest.fn(),
  }),
}));
jest.mock('react-redux', () => ({
  useSelector: () => ({
    reduceNoiseAi: 'Reduce',
    convertVoiceAi: 'Convert',
    playTip: 'Play [{0}]',
    pauseTip: 'Pause [{0}]',
    recordStartFailed: 'Recording could not start: {0}',
    changeFailed: 'Could not update the recording: {0}',
  }),
  shallowEqual: jest.fn(),
}));
jest.mock('../selector', () => ({
  wsAudioPlayerSelector: jest.fn(),
  audioDownloadSelector: jest.fn(),
}));
jest.mock('./MicrophoneDialog', () => ({ MicrophoneDialog: () => null }));
jest.mock('./ConvertVoiceDialog', () => ({ ConvertVoiceDialog: () => null }));
jest.mock('./AiProcessing', () => ({ AiProcessing: () => null }));
const mockPasted = new Blob(['pasted']);
jest.mock('./AudioCopyPaste', () => {
  const MockAudioCopyPaste = ({
    onPaste,
  }: {
    onPaste: (audio: Blob) => void;
  }) => <button onClick={() => onPaste(mockPasted)}>copy paste</button>;
  MockAudioCopyPaste.displayName = 'MockAudioCopyPaste';
  return {
    AudioCopyPaste: MockAudioCopyPaste,
    setClip: (...args: unknown[]) => mockSetClip(...args),
  };
});
jest.mock('../control/NoChickenIcon', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../control/VoiceConversionLogo', () => ({
  __esModule: true,
  default: () => null,
}));

// imported after the mocks so the player picks them up
import {
  AudioPlayer,
  type AudioPlayerHandle,
  type AudioPlayerProps,
} from './AudioPlayer';
import {
  estimatedLiveWavBytes,
  estimatedOpusBytes,
} from '../utils/mediaRecordSize';
import { CaptureAcquireSupersededError } from '../crud/useUserMedia';

const AUDIO = new Blob(['audio']);
const DURATION = 10;
/** Matches the typeLimit mock. */
const LIMIT_MB = 2;

const emit = (evt: string, ...args: unknown[]) =>
  act(() => (mockListeners[evt] ?? []).forEach((cb) => cb(...args)));

const renderPlayer = (props: AudioPlayerProps = {}) => {
  const ref = createRef<AudioPlayerHandle>();
  render(
    <ThemeProvider theme={createAppTheme('en')}>
      <AudioPlayer ref={ref} {...props} />
    </ThemeProvider>
  );
  return ref;
};

/** Renders the player and decodes its audio, as when a clip finishes loading. */
const renderLoaded = (props: AudioPlayerProps = {}) => {
  const ref = renderPlayer({ audioSource: AUDIO, ...props });
  emit('decode', DURATION);
  return ref;
};

const button = (name: string) => screen.getByRole('button', { name });

describe('AudioPlayer', () => {
  beforeAll(() => {
    // jsdom does not implement object URLs.
    URL.createObjectURL = jest.fn(() => 'blob:audio');
    URL.revokeObjectURL = jest.fn();
  });

  beforeEach(() => {
    mockListeners = {};
    mockPassage.recording = false;
    mockStep.saveAsWav = false;
    mockFeatures = { noNoise: true, deltaVoice: true, normalize: true };
  });

  describe('loading', () => {
    it('keeps play disabled until the audio decodes', () => {
      const onReady = jest.fn();
      renderPlayer({ audioSource: AUDIO, onReady });
      expect(button('passage play')).toBeDisabled();

      emit('decode', DURATION);

      expect(button('passage play')).toBeEnabled();
      expect(screen.getByText('0:00 / 0:10')).toBeInTheDocument();
      expect(onReady).toHaveBeenCalledWith(DURATION);
    });

    it('prefixes aria-labels with the label prop', () => {
      renderPlayer({ label: 'source' });
      expect(button('source play')).toBeInTheDocument();
    });
  });

  describe('playback', () => {
    it('toggles between play and pause', async () => {
      renderLoaded();

      await userEvent.click(button('passage play'));
      expect(mockWs.play).toHaveBeenCalledTimes(1);

      await userEvent.click(button('passage pause'));
      expect(mockWs.pause).toHaveBeenCalledTimes(1);
      expect(button('passage play')).toBeInTheDocument();
    });

    it('shows and reports the current time', () => {
      const onTimeUpdate = jest.fn();
      renderLoaded({ onTimeUpdate });

      emit('timeupdate', 3);

      expect(screen.getByText('0:03 / 0:10')).toBeInTheDocument();
      expect(onTimeUpdate).toHaveBeenCalledWith(3);
    });

    it('stops at the end of a sticky selection and seeks back', async () => {
      mockWs.isPlaying.mockReturnValueOnce(true);
      renderLoaded({ stickySelection: { start: 2, end: 4 } });
      await userEvent.click(button('passage play'));

      emit('timeupdate', 4);

      expect(mockWs.pause).toHaveBeenCalledTimes(1);
      expect(mockWs.setTime).toHaveBeenLastCalledWith(2);
    });

    it('calls onFinish at the end of the clip', () => {
      const onFinish = jest.fn();
      renderLoaded({ onFinish });

      emit('finish');

      expect(onFinish).toHaveBeenCalledTimes(1);
    });
  });

  describe('recording', () => {
    it('shows record instead of play when no audio is loaded', () => {
      renderPlayer({ showRecordButton: true });
      expect(button('passage start recording')).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'passage play' })
      ).not.toBeInTheDocument();
    });

    it('shows play instead of record once audio is loaded', () => {
      renderLoaded({ showRecordButton: true });
      expect(button('passage play')).toBeInTheDocument();
    });

    it('starts the recorder when record is clicked', async () => {
      renderPlayer({ showRecordButton: true });
      await userEvent.click(button('passage start recording'));
      expect(mockStartRecording).toHaveBeenCalledTimes(1);
    });

    it('leaves the cursor at the end of the take', async () => {
      const ref = renderLoaded();
      emit('timeupdate', 3);

      await act(() => ref.current!.startRecording());
      const onRecorded = mockStartRecording.mock.calls[0][3];
      act(() => onRecorded(new Blob(['recorded'])));
      const [, onDecode] = mockWs.once.mock.calls.find(
        ([evt]) => evt === 'decode'
      );
      // A 2-second take recorded at 0:03 of the 10-second audio.
      onDecode(DURATION + 2);

      expect(mockWs.setTime).toHaveBeenLastCalledWith(5);
    });

    it('releases the take and tells the user when stop fails (TT-7972)', async () => {
      mockShowMessage.mockClear();
      mockLogError.mockClear();
      const onRecordingChange = jest.fn();
      const ref = renderLoaded({ onRecordingChange });
      await act(() => ref.current!.startRecording());
      expect(onRecordingChange).toHaveBeenLastCalledWith(true);

      const failure = new Error('disk full');
      mockStopRecording.mockRejectedValueOnce(failure);
      await act(async () => ref.current!.stopRecording());

      expect(onRecordingChange).toHaveBeenLastCalledWith(false);
      expect(mockShowMessage).toHaveBeenCalledWith(
        'Could not update the recording: disk full',
        'error'
      );
      expect(mockLogError).toHaveBeenCalledWith('error', undefined, failure);
    });

    it('keeps the microphone while a take is recording (TT-7972)', async () => {
      const player = () => (
        <ThemeProvider theme={createAppTheme('en')}>
          <AudioPlayer audioSource={AUDIO} allowRecord />
        </ThemeProvider>
      );
      const { rerender } = render(player());
      emit('decode', DURATION);
      await userEvent.click(button('passage audio menu'));
      const selectMic = () =>
        screen.getByRole('menuitem', { name: 'passage select microphone' });
      expect(selectMic()).not.toHaveAttribute('aria-disabled', 'true');

      // Recording starts from the hotkey while the menu is open.
      mockPassage.recording = true;
      rerender(player());
      expect(selectMic()).toHaveAttribute('aria-disabled', 'true');
    });
  });

  describe('microphone (TT-7901)', () => {
    beforeEach(() => {
      mockShowMessage.mockClear();
      mockLogError.mockClear();
    });

    it('stays quiet when a newer request takes over the microphone', async () => {
      mockGetMic.mockImplementationOnce(() =>
        Promise.reject(new CaptureAcquireSupersededError())
      );

      renderPlayer({ allowRecord: true });
      await act(async () => {});

      expect(mockShowMessage).not.toHaveBeenCalled();
      expect(mockLogError).not.toHaveBeenCalled();
    });

    it('reports a real microphone failure to the user and to Bugsnag', async () => {
      const failure = new Error('device exploded');
      mockGetMic.mockImplementationOnce(() => Promise.reject(failure));

      renderPlayer({ allowRecord: true });
      await act(async () => {});

      expect(mockShowMessage).toHaveBeenCalledWith(
        'Recording could not start: device exploded',
        'error'
      );
      expect(mockLogError).toHaveBeenCalledWith('error', undefined, failure);
    });

    it('tells the user, but logs only a breadcrumb, when the microphone is blocked', async () => {
      const denied = new DOMException('Permission denied', 'NotAllowedError');
      mockGetMic.mockImplementationOnce(() => Promise.reject(denied));

      renderPlayer({ allowRecord: true });
      await act(async () => {});

      expect(mockShowMessage).toHaveBeenCalledWith(
        'Recording could not start: Permission denied',
        'error'
      );
      expect(mockLogError).toHaveBeenCalledWith('info', undefined, denied);
    });
  });

  describe('upload size', () => {
    it('reports the compressed size when the audio decodes', () => {
      const onSizeChange = jest.fn();
      renderPlayer({ audioSource: AUDIO, onSizeChange });

      emit('decode', DURATION);

      expect(onSizeChange).toHaveBeenLastCalledWith({
        status: 'ok',
        bytes: estimatedOpusBytes(DURATION, 1),
        limitMb: LIMIT_MB,
      });
    });

    it('estimates a WAV save from the length while recording, and leaves the regions alone', () => {
      mockStep.saveAsWav = true;
      mockPassage.recording = true;
      const onReady = jest.fn();
      const onSizeChange = jest.fn();
      renderPlayer({ audioSource: AUDIO, onReady, onSizeChange });
      mockRegions.getRegions.mockClear();
      mockRegions.addRegion.mockClear();

      emit('decode', 5);

      expect(onReady).toHaveBeenCalledWith(5);
      expect(onSizeChange).toHaveBeenLastCalledWith({
        status: 'ok',
        bytes: estimatedLiveWavBytes(5, 1),
        limitMb: LIMIT_MB,
      });
      expect(mockRegions.getRegions).not.toHaveBeenCalled();
      expect(mockRegions.addRegion).not.toHaveBeenCalled();
    });

    it('reports nothing to upload when the audio is cleared', async () => {
      const onSizeChange = jest.fn();
      renderLoaded({ showTrash: true, onSizeChange });

      await userEvent.click(button('passage audio menu'));
      await userEvent.click(
        screen.getByRole('menuitem', { name: 'passage reset audio' })
      );

      expect(onSizeChange).toHaveBeenLastCalledWith({
        status: 'ok',
        bytes: 0,
        limitMb: LIMIT_MB,
      });
    });
  });

  describe('selection', () => {
    it('shows the selected range and clears it on waveform click', () => {
      const onSelectionChange = jest.fn();
      const ref = renderLoaded({ onSelectionChange });

      act(() => ref.current!.updateSelection({ start: 2, end: 4 }));
      expect(screen.getByText('0:02 - 0:04')).toBeInTheDocument();
      expect(onSelectionChange).toHaveBeenLastCalledWith(
        { start: 2, end: 4 },
        'user'
      );

      emit('click', 0.5);
      expect(screen.getByText('0:00 / 0:10')).toBeInTheDocument();
      expect(onSelectionChange).toHaveBeenLastCalledWith(null, 'user');
    });

    it('keeps a sticky selection on waveform click', () => {
      renderLoaded({ stickySelection: { start: 2, end: 4 } });

      emit('click', 0.5);

      expect(screen.getByText('0:02 - 0:04')).toBeInTheDocument();
    });
  });

  describe('onWaveformClick', () => {
    it('passes the nearest marker within the grace distance', () => {
      const onWaveformClick = jest.fn();
      // 100px wide over 10s, so 2px away from the marker at 5s.
      renderLoaded({ markers: [5], onWaveformClick });

      emit('click', 0.52);

      expect(onWaveformClick).toHaveBeenCalledWith(5.2, 5);
    });

    it('passes no marker when the click is outside the grace distance', () => {
      const onWaveformClick = jest.fn();
      renderLoaded({ markers: [5], onWaveformClick });

      emit('click', 0.8);

      expect(onWaveformClick).toHaveBeenCalledWith(8, undefined);
    });
  });

  describe('editing', () => {
    it('hides undo until there is something to undo', () => {
      renderLoaded();
      expect(
        screen.queryByRole('button', { name: 'passage undo' })
      ).not.toBeInTheDocument();
    });

    it('disables cut until there is a selection', () => {
      renderLoaded({ showCut: true });
      expect(button('passage cut')).toBeDisabled();
    });

    it('cuts the selection, and undo restores the audio', async () => {
      const spliced = new Blob(['spliced']);
      mockSpliceAudio.mockResolvedValueOnce(spliced);
      const onAudioChange = jest.fn();
      const ref = renderLoaded({ showCut: true, onAudioChange });
      act(() => ref.current!.updateSelection({ start: 2, end: 4 }));

      await userEvent.click(button('passage cut'));

      expect(mockSpliceAudio).toHaveBeenCalledWith(AUDIO, 2, 4);
      expect(onAudioChange).toHaveBeenLastCalledWith(spliced);

      await userEvent.click(button('passage undo'));

      expect(onAudioChange).toHaveBeenLastCalledWith(AUDIO, undefined);
      expect(screen.getByText('0:02 - 0:04')).toBeInTheDocument();
    });

    it('puts the cut audio on the clipboard', async () => {
      const cut = new Blob(['cut']);
      mockClipAudio.mockResolvedValueOnce(cut);
      const ref = renderLoaded({ showCut: true });
      act(() => ref.current!.updateSelection({ start: 2, end: 4 }));

      await userEvent.click(button('passage cut'));

      expect(mockClipAudio).toHaveBeenCalledWith(AUDIO, 2, 4);
      expect(mockSetClip).toHaveBeenCalledWith(cut);
    });

    it('inserts silence at the current time', async () => {
      const withSilence = new Blob(['silence']);
      mockInsertSilenceAudio.mockResolvedValueOnce(withSilence);
      const onAudioChange = jest.fn();
      renderLoaded({ showSilence: true, onAudioChange });
      emit('timeupdate', 3);

      await userEvent.click(button('passage insert silence'));

      expect(mockInsertSilenceAudio).toHaveBeenCalledWith(AUDIO, 3, 0.5);
      expect(onAudioChange).toHaveBeenLastCalledWith(withSilence);
    });

    it('clears the audio from the menu', async () => {
      const onAudioChange = jest.fn();
      renderLoaded({ showTrash: true, onAudioChange });

      await userEvent.click(button('passage audio menu'));
      await userEvent.click(
        screen.getByRole('menuitem', { name: 'passage reset audio' })
      );

      expect(onAudioChange).toHaveBeenLastCalledWith(null);
      expect(screen.getByText('0:00 / 0:00')).toBeInTheDocument();
      expect(button('passage play')).toBeDisabled();
    });
  });

  describe('copy and paste', () => {
    beforeEach(() => {
      mockGlobals.offline = true;
      mockPassage.isBoldWorkflow = false;
    });

    const queryCopyPaste = () =>
      screen.queryByRole('button', { name: 'copy paste' });

    it('offers copy and paste on a player that records without the record button', () => {
      renderLoaded({ allowRecord: true });
      expect(button('copy paste')).toBeInTheDocument();
    });

    it('does not offer copy and paste with the record button', () => {
      renderLoaded({ showRecordButton: true });
      expect(queryCopyPaste()).not.toBeInTheDocument();
    });

    it('does not offer copy and paste outside an offline session', () => {
      mockGlobals.offline = false;
      renderLoaded({ allowRecord: true });
      expect(queryCopyPaste()).not.toBeInTheDocument();
    });

    it('does not offer copy and paste in the bold workflow', () => {
      mockPassage.isBoldWorkflow = true;
      renderLoaded({ allowRecord: true });
      expect(queryCopyPaste()).not.toBeInTheDocument();
    });

    it('loads the pasted audio, and undo restores the audio', async () => {
      const onAudioChange = jest.fn();
      renderLoaded({ allowRecord: true, onAudioChange });

      await userEvent.click(button('copy paste'));

      expect(onAudioChange).toHaveBeenLastCalledWith(mockPasted);

      await userEvent.click(button('passage undo'));

      expect(onAudioChange).toHaveBeenLastCalledWith(AUDIO, undefined);
    });
  });

  describe('download', () => {
    it('downloads the current audio from the menu', async () => {
      const audio = new Blob(['audio'], { type: 'audio/webm;codecs=opus' });
      const downloads: string[] = [];
      // jsdom does not implement navigation.
      const click = jest
        .spyOn(HTMLAnchorElement.prototype, 'click')
        .mockImplementation(function (this: HTMLAnchorElement) {
          downloads.push(this.download);
        });
      renderLoaded({ audioSource: audio });

      await userEvent.click(button('passage audio menu'));
      await userEvent.click(
        screen.getByRole('menuitem', { name: 'passage download audio' })
      );

      expect(URL.createObjectURL).toHaveBeenLastCalledWith(audio);
      expect(downloads).toEqual(['audio.webm']);
      click.mockRestore();
    });

    it('hides the menu when download is the only item and is turned off', () => {
      renderLoaded({ showDownload: false });
      expect(
        screen.queryByRole('button', { name: 'passage audio menu' })
      ).not.toBeInTheDocument();
    });
  });

  // TT-7925: Team Settings turns these menu items on and off.
  describe('experimental features', () => {
    const aiItems = [
      'passage reduce noise',
      'passage convert voice',
      'passage normalize',
    ];
    const openMenu = async () => {
      renderLoaded({ allowRecord: true });
      await userEvent.click(button('passage audio menu'));
    };

    beforeEach(() => {
      mockGlobals.offline = false;
    });

    it('offers the features the team turned on', async () => {
      await openMenu();
      for (const name of aiItems)
        expect(screen.getByRole('menuitem', { name })).toBeInTheDocument();
    });

    it('hides the features the team turned off', async () => {
      mockFeatures = { noNoise: false, deltaVoice: false, normalize: false };
      await openMenu();
      for (const name of aiItems)
        expect(screen.queryByRole('menuitem', { name })).toBeNull();
      expect(
        screen.getByRole('menuitem', { name: 'passage select microphone' })
      ).toBeInTheDocument();
    });

    it('hides the AI server features while offline, as WSAudioPlayer does', async () => {
      mockGlobals.offline = true;
      await openMenu();
      expect(
        screen.queryByRole('menuitem', { name: 'passage reduce noise' })
      ).toBeNull();
      expect(
        screen.queryByRole('menuitem', { name: 'passage convert voice' })
      ).toBeNull();
      expect(
        screen.getByRole('menuitem', { name: 'passage normalize' })
      ).toBeInTheDocument();
    });

    it('hides them when the team never set any', async () => {
      mockFeatures = undefined;
      await openMenu();
      for (const name of aiItems)
        expect(screen.queryByRole('menuitem', { name })).toBeNull();
    });
  });
});
