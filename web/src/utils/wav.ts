/** Decoders divide 16-bit samples by 32768, so encoding with the same scale round-trips exactly. */
const PCM16_SCALE = 0x8000;
const PCM16_MAX = 0x7fff;
const WAV_HEADER_BYTES = 44;
const BYTES_PER_SAMPLE = 2;

function floatToPcm16(sample: number): number {
  return Math.max(
    -PCM16_SCALE,
    Math.min(PCM16_MAX, Math.round(sample * PCM16_SCALE))
  );
}

/**
 * Encodes one or two channels of Web Audio samples as a 16-bit PCM WAV.
 * `scaleToFit` lowers the whole take when a sample exceeds full scale;
 * without it such samples clip.
 */
export function encodeWAV(
  numChannels: number,
  sampleRate: number,
  data_left: Float32Array,
  data_right: Float32Array | null | undefined,
  scaleToFit = true
): DataView {
  function writeString(view: DataView, offset: number, str: string): void {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  }
  const samples = interleave(data_left, data_right);
  const dataBytes = samples.length * BYTES_PER_SAMPLE;
  const view = new DataView(new ArrayBuffer(WAV_HEADER_BYTES + dataBytes));

  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeString(view, 8, 'WAVE');
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * BYTES_PER_SAMPLE, true);
  view.setUint16(32, numChannels * BYTES_PER_SAMPLE, true);
  view.setUint16(34, BYTES_PER_SAMPLE * 8, true);
  writeString(view, 36, 'data');
  view.setUint32(40, dataBytes, true);

  // Older float takes can exceed full scale: scale down to keep their shape
  // rather than clip. A comparison, so a NaN sample can't silence the take.
  let peak = 1;
  if (scaleToFit)
    for (const sample of samples)
      if (Math.abs(sample) > peak) peak = Math.abs(sample);
  samples.forEach((sample, i) =>
    view.setInt16(
      WAV_HEADER_BYTES + i * BYTES_PER_SAMPLE,
      floatToPcm16(sample / peak),
      true
    )
  );
  return view;
}

const interleave = (
  left: Float32Array,
  right: Float32Array | null | undefined
): Float32Array => {
  if (!right) return left;
  const interleaved = new Float32Array(left.length + right.length);
  for (let src = 0, dst = 0; src < left.length; src++, dst += 2) {
    interleaved[dst] = left[src] ?? 0;
    interleaved[dst + 1] = right[src] ?? 0;
  }
  return interleaved;
};
