import { useEffect, useState } from 'react';
import type { IPassageRecordStrings } from '../model';
import { MB } from '../utils/mb';
import { toError } from '../utils/toError';
import {
  estimatedLiveWavBytes,
  estimatedOpusBytes,
  wavChannelCount,
} from '../utils/mediaRecordSize';

export type SizeStatus = 'pending' | 'ok' | 'warn' | 'over' | 'rejected';

/** limitMb is included so callers' messages can show the limit. */
export type SizePackage = {
  status: SizeStatus;
  bytes: number;
  limitMb: number;
};

/** Within this many MB of the limit, warn but still allow save. */
const NEAR_LIMIT_MB = 1;

export type RejectionKind = 'afterCompression' | 'compressFailed';

export type SizeRejection = {
  kind: RejectionKind;
  bytes: number;
  detail?: string;
};

type RejectedTake = SizeRejection & { blob: Blob };

export type SizeLimitInput = {
  audioBlob: Blob | undefined;
  recording: boolean;
  /** Seconds in the waveform: the live clock while recording, the take after. */
  waveformDuration: number;
  /** Upload the editor WAV as-is instead of encoding to Opus. */
  saveAsWav: boolean;
  sizeLimit: number;
  overTemplate: string;
  warnTemplate: string;
  afterCompressionTemplate: string;
  compressFailedTemplate: string;
  /** Must be stable (useCallback). A new identity re-reads the header. */
  onHeaderError: (error: Error) => void;
};

/**
 * Estimated upload size of the audio and its status. pending, over, and
 * rejected block save; warn still allows it. While recording, audioBytes is
 * the previous audio.
 */
export function estimateSize(input: {
  seconds: number;
  channels: number;
  saveAsWav: boolean;
  recording: boolean;
  audioBytes?: number;
  limitMb: number;
  headerPending?: boolean;
  rejected?: boolean;
}): SizePackage {
  const { seconds, channels, saveAsWav, recording, audioBytes, limitMb } =
    input;
  // Opusenc encodes at a fixed bitrate, so the upload depends only on how long
  // the audio is and whether it is stereo. That holds for a live take, a
  // recorder WAV, and an edited mp3 the editor re-exported as WAV.
  // While recording, a WAV save is estimated from the clock until the
  // recorder hands over the file.
  const bytes = !saveAsWav
    ? estimatedOpusBytes(seconds, channels)
    : recording || audioBytes === undefined
      ? estimatedLiveWavBytes(seconds, channels)
      : audioBytes;
  const result = (status: SizeStatus) => ({ status, bytes, limitMb });
  // While recording, the live clock is the audio being sized.
  if (!recording && input.rejected) return result('rejected');
  if (!recording && input.headerPending) return result('pending');
  if (bytes > limitMb * MB) return result('over');
  if (bytes > (limitMb - NEAR_LIMIT_MB) * MB) return result('warn');
  return result('ok');
}

/** Fills {0} with the size and {1} with the limit, both in MB. */
const formatMb = (template: string, bytes: number, limitMb: number) =>
  template
    .replace('{0}', (bytes / MB).toFixed(2))
    .replace('{1}', limitMb.toString());

/** The warning or error to show, or '' when there is none. Call during render. */
export function sizeMessage(
  size: SizePackage | undefined,
  t: Pick<IPassageRecordStrings, 'toobig' | 'toobigwarn'>
): string {
  if (size?.status === 'over')
    return formatMb(t.toobig, size.bytes, size.limitMb);
  if (size?.status === 'warn')
    return formatMb(t.toobigwarn, size.bytes, size.limitMb);
  return '';
}

export function useSizeLimit(input: SizeLimitInput) {
  const {
    audioBlob,
    recording,
    waveformDuration,
    saveAsWav,
    sizeLimit,
    overTemplate,
    warnTemplate,
    afterCompressionTemplate,
    compressFailedTemplate,
    onHeaderError,
  } = input;

  /** Channel count read from audioBlob's header. Opus prices stereo at 1.5 times mono. */
  const [wavChannels, setWavChannels] = useState<{
    blob?: Blob;
    count: number;
  }>({ count: 1 });
  /** Take whose encoded size already failed. A missing blob is a gap, not a new file. */
  const [rejectedTake, setRejectedTake] = useState<RejectedTake | undefined>();

  const channels = wavChannels.blob === audioBlob ? wavChannels.count : 1;
  const headerPending = !!audioBlob && wavChannels.blob !== audioBlob;
  // A different file drops the rejection in this render, before save is derived.
  const activeRejection =
    audioBlob && rejectedTake && rejectedTake.blob !== audioBlob
      ? undefined
      : rejectedTake;
  if (activeRejection !== rejectedTake) setRejectedTake(undefined);

  const formatSize = (template: string, bytes: number) =>
    formatMb(template, bytes, sizeLimit);

  const rejectionText = (rejection: SizeRejection) => {
    if (rejection.kind === 'afterCompression') {
      return formatSize(afterCompressionTemplate, rejection.bytes);
    }
    const sized = formatSize(overTemplate, rejection.bytes);
    return rejection.detail
      ? `${compressFailedTemplate} ${sized} ${rejection.detail}`
      : `${compressFailedTemplate} ${sized}`;
  };

  const limitBytes = sizeLimit * MB;
  const heldRejection =
    activeRejection !== undefined &&
    (audioBlob === activeRejection.blob || audioBlob === undefined)
      ? activeRejection
      : undefined;
  const size = estimateSize({
    seconds: waveformDuration,
    channels,
    saveAsWav,
    recording,
    audioBytes: audioBlob?.size,
    limitMb: sizeLimit,
    headerPending,
    rejected: heldRejection !== undefined,
  });
  const sizeStatus = size.status;
  const estimatedBytes = size.bytes;
  const sizeBlocksSave =
    sizeStatus === 'pending' ||
    sizeStatus === 'over' ||
    sizeStatus === 'rejected';
  const formattedRejection = heldRejection
    ? rejectionText(heldRejection)
    : undefined;
  const sizeWarning =
    sizeStatus === 'rejected'
      ? (formattedRejection ?? '')
      : sizeMessage(size, { toobig: overTemplate, toobigwarn: warnTemplate });

  useEffect(() => {
    if (!audioBlob) {
      setWavChannels({ count: 1 });
      return;
    }
    let cancelled = false;
    // A failed header read must not leave Save disabled. Price it as mono.
    void wavChannelCount(audioBlob)
      .then((count) => {
        if (!cancelled) setWavChannels({ blob: audioBlob, count });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        onHeaderError(toError(error));
        setWavChannels({ blob: audioBlob, count: 1 });
      });
    return () => {
      cancelled = true;
    };
  }, [audioBlob, onHeaderError]);

  return {
    sizeStatus,
    sizeBlocksSave,
    sizeWarning,
    estimatedBytes,
    limitBytes,
    rejectionMessage: formattedRejection,
    formatSize,
    rejectTake: (blob: Blob, rejection: SizeRejection) => {
      setRejectedTake({ blob, ...rejection });
      return rejectionText(rejection);
    },
    clearRejection: () => setRejectedTake(undefined),
  };
}
