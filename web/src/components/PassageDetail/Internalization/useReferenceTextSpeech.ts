import { useEffect, useRef, useState } from 'react';
import { ReferenceText } from '../../../business/referenceText/referenceText';
import {
  SpeakOutcome,
  Speaking,
  speakReferenceText,
} from '../../../business/referenceText/speakReferenceText';
import { ReferenceTextRank } from '../../../business/referenceText/useReferenceTextPassage';
import {
  orgDefaultTtsVoices,
  useOrgDefaults,
} from '../../../crud/useOrgDefaults';
import { parseVoiceRanking } from '../../../business/referenceText/voiceRanking';
import { audioManager, type AudioHandle } from '../../../utils/audioManager';

export const useReferenceTextSpeech = () => {
  const { getOrgDefault } = useOrgDefaults();
  const [speaking, setSpeaking] = useState<ReferenceTextRank>();
  const [progress, setProgress] = useState(0);
  const current = useRef<Speaking>(undefined);

  useEffect(() => () => current.current?.stop(), []);

  /** Starts speaking the rank, or stops it when it is already speaking. */
  const toggle = async (
    rank: ReferenceTextRank,
    referenceText: ReferenceText,
    text: string
  ): Promise<SpeakOutcome | undefined> => {
    if (speaking === rank) {
      current.current?.stop();
      return undefined;
    }
    const run: { speaking?: Speaking } = {};
    // Speech can't be resumed, so the handle has no pause: preempting stops it.
    const handle: AudioHandle = {
      play: () => {
        run.speaking = speakReferenceText(
          referenceText,
          text,
          setProgress,
          parseVoiceRanking(getOrgDefault(orgDefaultTtsVoices))
        );
        current.current = run.speaking;
      },
      stop: () => run.speaking?.stop(),
    };
    audioManager.play(handle);
    const started = run.speaking;
    if (!started) return undefined;
    setSpeaking(rank);
    setProgress(0);
    const outcome = await started.done;
    audioManager.release(handle);
    if (current.current === started) {
      current.current = undefined;
      setSpeaking(undefined);
      setProgress(0);
    }
    return outcome;
  };

  const stop = () => current.current?.stop();

  return { speaking, progress, toggle, stop };
};
