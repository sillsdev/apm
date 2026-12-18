import { encodeWAV } from '../utils/wav';

function readString(dv: DataView, offset: number, length: number): string {
  let s = '';
  for (let i = 0; i < length; i++) {
    s += String.fromCharCode(dv.getUint8(offset + i));
  }
  return s;
}

describe('wav helpers', () => {
  test('encodeWAV produces valid RIFF/WAVE header (stereo)', () => {
    const left = Float32Array.from([0, 0.5]);
    const right = Float32Array.from([0, 0.5]);
    const dv = encodeWAV(2, 44100, left, right);

    // Basic identifiers
    expect(readString(dv, 0, 4)).toBe('RIFF');
    expect(readString(dv, 8, 4)).toBe('WAVE');
    expect(readString(dv, 12, 4)).toBe('fmt ');
    expect(readString(dv, 36, 4)).toBe('data');

    // Channels
    expect(dv.getUint16(22, true)).toBe(2);
    // Sample rate
    expect(dv.getUint32(24, true)).toBe(44100);
    // Bits per sample
    expect(dv.getUint16(34, true)).toBe(16);

    // Data length = interleaved samples * 2 bytes
    const interleavedSamples = left.length + right.length;
    expect(dv.getUint32(40, true)).toBe(interleavedSamples * 2);

    // First few PCM samples (44 onwards) — first sample should be 0
    expect(dv.getInt16(44, true)).toBe(0);
    // Second sample corresponds to right[0] which is 0
    expect(dv.getInt16(46, true)).toBe(0);
    // Third sample (left[1] = 0.5) should be roughly half scale (~16383)
    const third = dv.getInt16(48, true);
    expect(third).toBeGreaterThan(8000);
    expect(third).toBeLessThan(20000);
  });

  test('encodeWAV byte rate matches a mono 16-bit stream', () => {
    const dv = encodeWAV(1, 16000, Float32Array.from([0, 0.5]), null);
    expect(dv.getUint32(28, true)).toBe(16000 * 1 * 2);
    expect(dv.getUint16(32, true)).toBe(2);
  });

  test('encodeWAV clamps full scale to the 16-bit range', () => {
    const dv = encodeWAV(1, 16000, Float32Array.from([1, -1]), null);
    expect([44, 46].map((at) => dv.getInt16(at, true))).toEqual([
      0x7fff, -0x8000,
    ]);
  });

  test('encodeWAV scales samples above full scale down instead of clipping', () => {
    const dv = encodeWAV(
      2,
      16000,
      Float32Array.from([2, 1]),
      Float32Array.from([-1, 0.5])
    );
    expect([44, 46, 48, 50].map((at) => dv.getInt16(at, true))).toEqual([
      0x7fff, -0x4000, 0x4000, 0x2000,
    ]);
  });

  test('encodeWAV without scaleToFit clips and leaves other samples alone', () => {
    const dv = encodeWAV(1, 16000, Float32Array.from([2, 0.5]), null, false);
    expect([44, 46].map((at) => dv.getInt16(at, true))).toEqual([
      0x7fff, 0x4000,
    ]);
  });

  test('encodeWAV ignores a NaN sample when scaling', () => {
    const dv = encodeWAV(1, 16000, Float32Array.from([NaN, 0.5]), null);
    expect([44, 46].map((at) => dv.getInt16(at, true))).toEqual([0, 0x4000]);
  });

  // Every edit decodes (sample / 32768) and re-encodes the whole take.
  test('encodeWAV round-trips decoded 16-bit samples without drift', () => {
    const pcm = [1, 16383, 16384, 32767, -1, -16384, -32768];
    const dv = encodeWAV(
      1,
      16000,
      Float32Array.from(pcm, (n) => n / 32768),
      null
    );
    expect(pcm.map((_, i) => dv.getInt16(44 + i * 2, true))).toEqual(pcm);
  });

  test('encodeWAV writes an empty data chunk for no samples', () => {
    const dv = encodeWAV(1, 16000, new Float32Array(0), null);
    expect(dv.byteLength).toBe(44);
    expect(dv.getUint32(40, true)).toBe(0);
  });
});
