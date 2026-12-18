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

/** Encodes an AudioBuffer to a 16-bit PCM WAV Blob. */
export async function audioBufferToWavBlob(buffer: AudioBuffer): Promise<Blob> {
  if (buffer.length === 0) {
    return new Blob([], { type: 'audio/wav' });
  }

  // Beyond stereo is a multi-input interface (TT-7805): the voice may be on any
  // channel, so save the loudest one as mono.
  const multiInput = buffer.numberOfChannels > 2;
  const left = buffer.getChannelData(
    multiInput ? loudestChannelIndex(buffer) : 0
  );
  const right =
    !multiInput && buffer.numberOfChannels > 1
      ? buffer.getChannelData(1)
      : null;
  const view = encodeWAV(right ? 2 : 1, buffer.sampleRate, left, right);
  return new Blob([view.buffer as ArrayBuffer], { type: 'audio/wav' });
}
