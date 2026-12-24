import { useEffect, useRef, useState } from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import { useSnackBar, AlertSeverity } from '../hoc/SnackBar';
import { ISharedStrings, IWsAudioPlayerStrings } from '../model';
import { sharedSelector, wsAudioPlayerSelector } from '../selector';
import { estimateAiSeconds, recordAiSample } from '../control/estimateAiTime';
import { useVoiceUrl } from '../crud/useVoiceUrl';
import { clipAudio, normalizeAudio, replaceAudioSegment } from './audioUtils';
import { AudioAiFunc, S3_POLL_MAX_WAIT_MS, useAudioAi } from './useAudioAi';
import { useCheckOnline } from './useCheckOnline';
import { useGlobal } from '../context/useGlobal';
import { logError, Severity } from './logErrorService';
import { toError } from './toError';

interface Run {
  current: boolean;
  stop: () => void;
}

export interface AiProgress {
  startedAt: number;
  estimateSec: number;
}

export const useAudioConversion = () => {
  const { requestAudioAi } = useAudioAi();
  const voiceUrl = useVoiceUrl();
  const { showMessage } = useSnackBar();
  const [reporter] = useGlobal('errorReporter');
  const t: IWsAudioPlayerStrings = useSelector(
    wsAudioPlayerSelector,
    shallowEqual
  );
  const ts: ISharedStrings = useSelector(sharedSelector, shallowEqual);
  const checkOnline = useCheckOnline('');
  const [progress, setProgress] = useState<AiProgress>();
  const runRef = useRef<Run | undefined>(undefined);

  // Stop polling when the player goes away.
  useEffect(() => () => runRef.current?.stop(), []);

  /** Resolves the audio with `range` run through `func`, or undefined if cancelled or failed. */
  const runAi = async (
    func: AudioAiFunc,
    audio: Blob,
    range: { start: number; end: number },
    failMessage: string,
    payload: (fileName: string) => Promise<Record<string, unknown>>
  ): Promise<Blob | undefined> => {
    const online = await new Promise<boolean>((resolve) =>
      checkOnline(resolve)
    );
    if (!online) {
      showMessage(ts.mustBeOnline);
      return undefined;
    }
    const run = { current: false } as Run;
    const cancelled = new Promise<undefined>((resolve) => {
      run.stop = () => {
        run.current = true;
        resolve(undefined);
      };
    });
    runRef.current = run;
    const startedAt = Date.now();
    const durationSec = range.end - range.start;
    setProgress({
      startedAt,
      estimateSec: estimateAiSeconds(
        func,
        durationSec,
        S3_POLL_MAX_WAIT_MS / 1000
      ),
    });

    const convert = async () => {
      const fileName = `${startedAt}ai.wav`;
      const body = await payload(fileName);
      const clip = await clipAudio(audio, range.start, range.end);
      const file = await new Promise<File>((resolve, reject) =>
        requestAudioAi({
          func,
          cancelRef: run,
          file: new File([clip], fileName, { type: 'audio/wav' }),
          payload: body,
          cb: (result) =>
            result instanceof File ? resolve(result) : reject(result),
        }).catch(reject)
      );
      recordAiSample(func, {
        durationSec,
        totalMs: Date.now() - startedAt,
        at: startedAt,
      });
      return (await replaceAudioSegment(audio, range.start, range.end, file))
        .blob;
    };

    try {
      return await Promise.race([convert(), cancelled]);
    } catch {
      // useAudioAi logs the failure. A cancelled run has already settled.
      showMessage(failMessage, AlertSeverity.Error);
      return undefined;
    } finally {
      if (runRef.current === run) setProgress(undefined);
    }
  };

  /** Resolves the audio with `range` noise-reduced, or undefined if cancelled or failed. */
  const suppressNoise = (audio: Blob, range: { start: number; end: number }) =>
    runAi(
      AudioAiFunc.noiseRemoval,
      audio,
      range,
      t.noiseremovalFailed,
      async (fileUrl) => ({ fileUrl })
    );

  /** Resolves the audio with `range` spoken in `voice`, or undefined if cancelled or failed. */
  const convertVoice = (
    audio: Blob,
    range: { start: number; end: number },
    voice: string
  ) =>
    runAi(
      AudioAiFunc.voiceConversion,
      audio,
      range,
      t.aiFailed
        .replace('{0}', voice)
        .replace('{1}', AudioAiFunc.voiceConversion),
      async (sourceUrl) => {
        const targetUrl = await voiceUrl(voice);
        if (!targetUrl) throw new Error(`no voice url for ${voice}`);
        return { sourceUrl, targetUrl };
      }
    );

  /** Resolves the audio with `range` normalized, or undefined if failed. */
  const normalize = async (
    audio: Blob,
    range: { start: number; end: number }
  ) => {
    const fail = (level: Severity, error: Error, message: string) => {
      logError(level, reporter, error);
      showMessage(t.normalizeFail.replace('{0}', message), AlertSeverity.Error);
      return undefined;
    };
    try {
      const normalized = await normalizeAudio(audio, range.start, range.end);
      // Too quiet is the user's audio, not a bug: a breadcrumb is enough.
      if (!normalized)
        return fail(
          Severity.info,
          new Error('normalize: audio too quiet'),
          t.tooQuiet
        );
      return normalized;
    } catch (err) {
      const error = toError(err);
      return fail(Severity.error, error, error.message);
    }
  };

  const cancel = () => runRef.current?.stop();

  return { progress, suppressNoise, convertVoice, normalize, cancel };
};
