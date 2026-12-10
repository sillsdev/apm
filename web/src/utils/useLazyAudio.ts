import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import { BlobStatus, useFetchMediaBlob } from '../crud/useFetchMediaBlob';
import { useGlobal } from '../context/useGlobal';
import { useSnackBar } from '../hoc/SnackBar';
import { ISharedStrings } from '../model';
import { sharedSelector } from '../selector';
import { audioManager, type AudioHandle } from './audioManager';
import logError, { Severity } from './logErrorService';
import type { TimeRange } from '../control/formatTime';
import { LazyAudioStatus } from './lazyAudioStatus';

export interface UseLazyAudioProps {
  /** Media file to play. Changing it stops playback and resets the clip. */
  mediaId: string;
  /** Play only this part of the media; an `end` of 0 plays to the end. */
  clip?: TimeRange;
  onFinish?: () => void;
  /** Speed multiplier; 1 is normal speed. */
  playbackRate?: number;
}

export interface LazyAudio {
  status: LazyAudioStatus;
  /** Playhead, in seconds from the clip start. */
  position: number;
  /** Clip length in seconds, or 0 while it is not known yet. */
  length: number;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  /** Move the playhead to `position` seconds from the clip start. */
  seek: (position: number) => void;
}

/**
 * Plays one media file, or a clip of one, through a plain HTMLAudioElement
 * registered with {@link audioManager}, so starting it pauses whatever else is
 * playing and vice versa.
 *
 * Nothing is fetched until playback is first requested, and the media is never
 * decoded, so an unplayed clip costs no network and no memory. Playback state is
 * owned here; callers only ask to play or pause.
 */
export function useLazyAudio({
  mediaId,
  clip,
  onFinish,
  playbackRate = 1,
}: UseLazyAudioProps): LazyAudio {
  const [blobState, fetchBlob] = useFetchMediaBlob();

  const [errorReporter] = useGlobal('errorReporter');
  const { showMessage } = useSnackBar();
  const ts: ISharedStrings = useSelector(sharedSelector, shallowEqual);

  const [status, setStatus] = useState(LazyAudioStatus.Idle);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [audioEle] = useState(() => {
    const audio = new Audio();
    audio.preload = 'auto';
    return audio;
  });
  // This player's entry in audioManager; rebuilt when the media or clip changes.
  const handleRef = useRef<Required<AudioHandle> | null>(null);

  const start = clip?.start ?? 0;
  const end = clip?.end ?? 0;
  const notifyFinish = useEffectEvent(() => onFinish?.());
  const reportError = useEffectEvent((error: Error | string) => {
    logError(Severity.error, errorReporter, error);
    showMessage(ts.mediaError);
  });
  const playIfWaiting = useEffectEvent(() => {
    if (status === LazyAudioStatus.Loading) handleRef.current?.play();
  });

  const requestPlay = () => {
    const handle = handleRef.current;
    if (!mediaId || !handle) return;
    if (!audioEle.src) {
      setStatus(LazyAudioStatus.Loading);
      fetchBlob(mediaId);
    }
    // Registering right away stops other audio now, and anything that pauses
    // this player before the download finishes cancels the play.
    audioManager.play(handle);
  };

  // The handle and the clip's rules. A new media or clip starts over, stopped
  // at the clip start.
  useEffect(() => {
    const rewind = () => {
      audioEle.currentTime = start;
      setTime(start);
    };
    const handle: Required<AudioHandle> = {
      play: () => {
        if (!audioEle.src) return; // still downloading; the download effect plays it
        const t = audioEle.currentTime;
        const stopAt = end > 0 ? end : audioEle.duration || 0;
        if (t < start || (stopAt > 0 && t >= stopAt)) rewind();
        Promise.resolve(audioEle.play()).catch((err: unknown) => {
          setStatus(LazyAudioStatus.Idle);
          audioManager.release(handle);
          reportError(err instanceof Error ? err : String(err));
        });
      },
      // While downloading, el.pause() does nothing; setting Idle is what
      // cancels the waiting play.
      pause: () => {
        audioEle.pause();
        setStatus(LazyAudioStatus.Idle);
      },
      stop: () => {
        audioEle.pause();
        rewind();
        setStatus(LazyAudioStatus.Idle);
      },
    };
    handleRef.current = handle;

    // WebM isn't supported right now (see TT-7899): MediaRecorder WebM reports an
    // Infinity duration, which is ignored here.
    const onDuration = () => {
      if (Number.isFinite(audioEle.duration)) setDuration(audioEle.duration);
    };
    const finish = () => {
      audioEle.pause();
      rewind();
      audioManager.release(handle);
      notifyFinish();
    };
    const onTime = () => {
      const t = audioEle.currentTime;
      if (end > 0 && t >= end) finish();
      else setTime(t);
    };
    const onPlay = () => setStatus(LazyAudioStatus.Playing);
    const onPause = () => {
      setStatus(LazyAudioStatus.Idle);
      audioManager.release(handle);
    };
    audioEle.addEventListener('loadedmetadata', onDuration);
    audioEle.addEventListener('durationchange', onDuration);
    audioEle.addEventListener('timeupdate', onTime);
    audioEle.addEventListener('play', onPlay);
    audioEle.addEventListener('pause', onPause);
    audioEle.addEventListener('ended', finish);

    rewind();

    return () => {
      audioEle.removeEventListener('loadedmetadata', onDuration);
      audioEle.removeEventListener('durationchange', onDuration);
      audioEle.removeEventListener('timeupdate', onTime);
      audioEle.removeEventListener('play', onPlay);
      audioEle.removeEventListener('pause', onPause);
      audioEle.removeEventListener('ended', finish);
      audioEle.pause();
      audioManager.release(handle);
      setStatus(LazyAudioStatus.Idle);
    };
  }, [audioEle, mediaId, start, end]);

  // A new src resets playbackRate to defaultPlaybackRate, so set both.
  useEffect(() => {
    audioEle.defaultPlaybackRate = playbackRate;
    audioEle.playbackRate = playbackRate;
  }, [audioEle, playbackRate]);

  // Once this media is downloaded, give the element its source,
  // and play it if nothing paused the player while it waited.
  useEffect(() => {
    if (blobState.id !== mediaId) return;
    if (blobState.blobStat === BlobStatus.ERROR) {
      setStatus(LazyAudioStatus.Idle);
      if (handleRef.current) audioManager.release(handleRef.current);
      reportError(blobState.error || 'media fetch failed');
      return;
    }
    if (blobState.blobStat !== BlobStatus.FETCHED) return;

    const url = URL.createObjectURL(blobState.blob);
    audioEle.src = url;
    playIfWaiting();

    return () => {
      audioEle.pause();
      audioEle.removeAttribute('src');
      audioEle.load();
      URL.revokeObjectURL(url);
      setDuration(0);
    };
  }, [audioEle, blobState, mediaId]);

  const pause = () => {
    const handle = handleRef.current;
    if (!handle) return;
    handle.pause();
    audioManager.release(handle);
  };

  const toggle = () => {
    if (status === LazyAudioStatus.Idle) requestPlay();
    else pause();
  };

  const seek = (position: number) => {
    const t = start + Math.max(0, position);
    audioEle.currentTime = t;
    setTime(t);
  };

  const stopAt = end > 0 ? end : duration;
  return {
    status,
    position: Math.max(0, time - start),
    length: Math.max(0, stopAt - start),
    play: requestPlay,
    pause,
    toggle,
    seek,
  };
}

export default useLazyAudio;
