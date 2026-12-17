import { act, renderHook } from '@testing-library/react';
import { ReferenceText } from '../../../business/referenceText/referenceText';
import type { SpeakOutcome } from '../../../business/referenceText/speakReferenceText';

const mockRanking = {
  en: [{ name: 'Zira', voiceURI: 'Zira', lang: 'en-US', localService: true }],
};
// The real module pulls in the store, whose localization package is ESM only.
jest.mock('../../../crud/useOrgDefaults', () => ({
  orgDefaultTtsVoices: 'ttsVoices',
  useOrgDefaults: () => ({
    getOrgDefault: (label: string) =>
      label === 'ttsVoices' ? mockRanking : undefined,
  }),
}));

let mockFinish: (outcome: SpeakOutcome) => void;
let mockProgress: ((percent: number) => void) | undefined;
const mockStop = jest.fn(() => mockFinish('stopped'));
jest.mock('../../../business/referenceText/speakReferenceText', () => ({
  speakReferenceText: jest.fn(
    (_r: unknown, _t: string, onProgress?: (p: number) => void) => {
      mockProgress = onProgress;
      return {
        done: new Promise<SpeakOutcome>((resolve) => (mockFinish = resolve)),
        stop: mockStop,
      };
    }
  ),
}));

import { useReferenceTextSpeech } from './useReferenceTextSpeech';
import { audioManager, useIsAudioPlaying } from '../../../utils/audioManager';
import { speakReferenceText } from '../../../business/referenceText/speakReferenceText';

const bsb = { id: 'BSB', language: 'eng' } as ReferenceText;

beforeEach(() => jest.clearAllMocks());
afterEach(() => audioManager.stop());

describe('useReferenceTextSpeech', () => {
  it('speaks a rank, shows its progress, and resolves how it ended', async () => {
    const { result } = renderHook(() => useReferenceTextSpeech());
    let outcome: Promise<SpeakOutcome | undefined>;
    act(() => {
      outcome = result.current.toggle('primary', bsb, 'text');
    });
    expect(speakReferenceText).toHaveBeenCalledWith(
      bsb,
      'text',
      expect.any(Function),
      mockRanking
    );
    expect(result.current.speaking).toBe('primary');
    act(() => mockProgress?.(40));
    expect(result.current.progress).toBe(40);
    await act(async () => {
      mockFinish('ended');
      await expect(outcome).resolves.toBe('ended');
    });
    expect(result.current.speaking).toBeUndefined();
    expect(result.current.progress).toBe(0);
  });

  it('pauses the audioManager player in progress when speaking starts', () => {
    const player = { play: jest.fn(), pause: jest.fn(), stop: jest.fn() };
    act(() => audioManager.play(player));
    const { result } = renderHook(() => useReferenceTextSpeech());
    act(() => {
      void result.current.toggle('primary', bsb, 'text');
    });
    expect(player.pause).toHaveBeenCalled();
  });

  it('counts as audioManager playback until it finishes', async () => {
    const { result } = renderHook(() => ({
      speech: useReferenceTextSpeech(),
      playing: useIsAudioPlaying(),
    }));
    let outcome: Promise<SpeakOutcome | undefined>;
    act(() => {
      outcome = result.current.speech.toggle('primary', bsb, 'text');
    });
    expect(result.current.playing).toBe(true);
    await act(async () => {
      mockFinish('ended');
      await outcome;
    });
    expect(result.current.playing).toBe(false);
  });

  it('stops when the speaking rank is toggled again', async () => {
    const { result } = renderHook(() => useReferenceTextSpeech());
    act(() => {
      void result.current.toggle('primary', bsb, 'text');
    });
    await act(async () => {
      await result.current.toggle('primary', bsb, 'text');
    });
    expect(mockStop).toHaveBeenCalled();
    expect(speakReferenceText).toHaveBeenCalledTimes(1);
    expect(result.current.speaking).toBeUndefined();
  });

  it('stops when an audioManager player starts', () => {
    const { result } = renderHook(() => useReferenceTextSpeech());
    act(() => {
      void result.current.toggle('primary', bsb, 'text');
    });
    act(() =>
      audioManager.play({ play: jest.fn(), pause: jest.fn(), stop: jest.fn() })
    );
    expect(mockStop).toHaveBeenCalled();
  });

  it('stops when unmounted', () => {
    const { result, unmount } = renderHook(() => useReferenceTextSpeech());
    act(() => {
      void result.current.toggle('primary', bsb, 'text');
    });
    unmount();
    expect(mockStop).toHaveBeenCalled();
  });
});
