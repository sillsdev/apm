import { encodeWAV } from './wav';

/** Index of the channel with the most energy (first channel on ties). */
export function loudestChannelIndex(buffer: AudioBuffer): number {
  let best = 0;
  let bestEnergy = -1;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    let energy = 0;
    for (const sample of buffer.getChannelData(ch)) energy += sample * sample;
    if (energy > bestEnergy) {
      best = ch;
      bestEnergy = energy;
    }
  }
  return best;
}

/** The channels audioBufferToWavBlob saves: one or two, left first. */
export function savedChannels(buffer: AudioBuffer): Float32Array[] {
  // Beyond stereo is a multi-input interface (TT-7805): the voice may be on any
  // channel, so save the loudest one as mono.
  if (buffer.numberOfChannels > 2)
    return [buffer.getChannelData(loudestChannelIndex(buffer))];
  return Array.from({ length: buffer.numberOfChannels }, (_, ch) =>
    buffer.getChannelData(ch)
  );
}

export interface WavBlobOptions {
  /** The channels to save; savedChannels(buffer) by default. */
  channels?: Float32Array[];
  /** See encodeWAV. Range edits turn it off so audio outside the range keeps its level. */
  scaleToFit?: boolean;
}

/** Encodes an AudioBuffer to a 16-bit PCM WAV Blob. */
export async function audioBufferToWavBlob(
  buffer: AudioBuffer,
  { channels = savedChannels(buffer), scaleToFit = true }: WavBlobOptions = {}
): Promise<Blob> {
  if (buffer.length === 0) {
    return new Blob([], { type: 'audio/wav' });
  }
  const [left, right = null] = channels;
  const view = encodeWAV(
    right ? 2 : 1,
    buffer.sampleRate,
    left!,
    right,
    scaleToFit
  );
  return new Blob([view.buffer as ArrayBuffer], { type: 'audio/wav' });
}
