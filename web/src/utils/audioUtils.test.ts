import { audioBufferToWavBlob } from './audioBufferToWavBlob';
import {
  clipAudio,
  insertAudio,
  insertSilenceAudio,
  normalizeAudio,
  normalizeBuffer,
  replaceAudioSegment,
  spliceAudio,
} from './audioUtils';

// jsdom has no Web Audio. The fakes decode the 16-bit WAV that
// audioBufferToWavBlob writes, so each test round-trips real WAV bytes.

const RATE = 10; // 1 sample = 0.1 s
const WAV_HEADER_BYTES = 44;
const WAV_CHANNELS_OFFSET = 22;
const WAV_SAMPLE_RATE_OFFSET = 24;
const WAV_FORMAT_OFFSET = 20;
const FLOAT_FORMAT = 3;

const PCM16_SCALE = 0x8000;

/** Samples in sixteenths, which 16-bit PCM stores exactly. */
const s = (...ns: number[]) => ns.map((n) => n / 16);
const ONE_SECOND = s(1, 2, 3, 4, 5, 6, 7, 8, 9, 10);

class FakeAudioBuffer {
  private channels: Float32Array[];
  constructor(
    public numberOfChannels: number,
    public length: number,
    public sampleRate: number
  ) {
    this.channels = Array.from(
      { length: numberOfChannels },
      () => new Float32Array(length)
    );
  }
  get duration() {
    return this.length / this.sampleRate;
  }
  getChannelData(ch: number) {
    return this.channels[ch];
  }
}

function decodeWav(bytes: ArrayBuffer): FakeAudioBuffer {
  const view = new DataView(bytes);
  const numChannels = view.getUint16(WAV_CHANNELS_OFFSET, true);
  const isFloat = view.getUint16(WAV_FORMAT_OFFSET, true) === FLOAT_FORMAT;
  const data = bytes.slice(WAV_HEADER_BYTES);
  const interleaved = isFloat ? new Float32Array(data) : new Int16Array(data);
  const scale = isFloat ? 1 : PCM16_SCALE;
  const audio = new FakeAudioBuffer(
    numChannels,
    interleaved.length / numChannels,
    view.getUint32(WAV_SAMPLE_RATE_OFFSET, true)
  );
  interleaved.forEach((sample, i) => {
    audio.getChannelData(i % numChannels)[Math.floor(i / numChannels)] =
      sample / scale;
  });
  return audio;
}

/** A mono float WAV, as takes were saved before 16-bit: samples may exceed 1. */
function floatWav(samples: number[], sampleRate: number): Blob {
  const view = new DataView(
    new ArrayBuffer(WAV_HEADER_BYTES + samples.length * 4)
  );
  view.setUint16(WAV_FORMAT_OFFSET, FLOAT_FORMAT, true);
  view.setUint16(WAV_CHANNELS_OFFSET, 1, true);
  view.setUint32(WAV_SAMPLE_RATE_OFFSET, sampleRate, true);
  samples.forEach((s, i) => view.setFloat32(WAV_HEADER_BYTES + i * 4, s, true));
  return new Blob([view.buffer]);
}

class FakeAudioContext {
  async decodeAudioData(bytes: ArrayBuffer) {
    return decodeWav(bytes);
  }
  async close() {
    /* nothing to release */
  }
}

/**
 * Renders its one source at the context's rate and channel count:
 * nearest-sample resampling, and mono copied to every channel.
 */
class FakeOfflineAudioContext {
  destination = {};
  private input: FakeAudioBuffer | undefined;
  constructor(
    private channels: number,
    private length: number,
    public sampleRate: number
  ) {}
  createBuffer(channels: number, length: number, rate: number) {
    return new FakeAudioBuffer(channels, length, rate);
  }
  createBufferSource() {
    const source = {
      buffer: undefined as FakeAudioBuffer | undefined,
      connect: () => undefined,
      start: () => {
        this.input = source.buffer;
      },
    };
    return source;
  }
  async startRendering() {
    const out = new FakeAudioBuffer(
      this.channels,
      this.length,
      this.sampleRate
    );
    const src = this.input!;
    for (let ch = 0; ch < this.channels; ch++) {
      const from = src.getChannelData(Math.min(ch, src.numberOfChannels - 1));
      const to = out.getChannelData(ch);
      for (let i = 0; i < this.length; i++) {
        to[i] =
          from[
            Math.min(
              from.length - 1,
              Math.floor((i * src.sampleRate) / this.sampleRate)
            )
          ];
      }
    }
    return out;
  }
}

/** Encode channels of samples as a WAV Blob. */
function wav(channels: number[][], sampleRate = RATE): Promise<Blob> {
  const audio = new FakeAudioBuffer(
    channels.length,
    channels[0].length,
    sampleRate
  );
  channels.forEach((samples, ch) => audio.getChannelData(ch).set(samples));
  return audioBufferToWavBlob(audio as unknown as AudioBuffer);
}

async function read(blob: Blob) {
  const audio = decodeWav(await blob.arrayBuffer());
  return {
    sampleRate: audio.sampleRate,
    channels: Array.from({ length: audio.numberOfChannels }, (_, ch) =>
      Array.from(audio.getChannelData(ch))
    ),
  };
}

const g = globalThis as unknown as Record<string, unknown>;
const saved = {
  AudioContext: g.AudioContext,
  OfflineAudioContext: g.OfflineAudioContext,
};

beforeEach(() => {
  g.AudioContext = FakeAudioContext;
  g.OfflineAudioContext = FakeOfflineAudioContext;
});

afterEach(() => {
  Object.assign(g, saved);
});

describe('spliceAudio', () => {
  it('removes the selected range and keeps the audio on either side', async () => {
    const out = await spliceAudio(await wav([ONE_SECOND]), 0.3, 0.7);
    expect(await read(out)).toEqual({
      sampleRate: RATE,
      channels: [s(1, 2, 3, 8, 9, 10)],
    });
  });
});

describe('clipAudio', () => {
  it('keeps only the selected range', async () => {
    const out = await clipAudio(await wav([ONE_SECOND]), 0.3, 0.7);
    expect(await read(out)).toEqual({
      sampleRate: RATE,
      channels: [s(4, 5, 6, 7)],
    });
  });
});

describe('insertSilenceAudio', () => {
  it('inserts silence at the given time and shifts the rest later', async () => {
    const out = await insertSilenceAudio(await wav([ONE_SECOND]), 0.3, 0.2);
    expect(await read(out)).toEqual({
      sampleRate: RATE,
      channels: [s(1, 2, 3, 0, 0, 4, 5, 6, 7, 8, 9, 10)],
    });
  });
});

describe('replaceAudioSegment', () => {
  it('swaps a range for shorter replacement audio', async () => {
    const { blob, replacementDuration } = await replaceAudioSegment(
      await wav([ONE_SECOND]),
      0.3,
      0.7,
      await wav([s(11, 12)])
    );
    expect(await read(blob)).toEqual({
      sampleRate: RATE,
      channels: [s(1, 2, 3, 11, 12, 8, 9, 10)],
    });
    expect(replacementDuration).toBeCloseTo(0.2);
  });

  it('swaps a range for longer replacement audio', async () => {
    const { blob, replacementDuration } = await replaceAudioSegment(
      await wav([ONE_SECOND]),
      0.4,
      0.5,
      await wav([s(11, 12, 13)])
    );
    expect((await read(blob)).channels).toEqual([
      s(1, 2, 3, 4, 11, 12, 13, 6, 7, 8, 9, 10),
    ]);
    expect(replacementDuration).toBeCloseTo(0.3);
  });

  it('renders a replacement at another sample rate to the take rate', async () => {
    const { blob, replacementDuration } = await replaceAudioSegment(
      await wav([ONE_SECOND]),
      0.3,
      0.7,
      await wav([s(11, 12, 13)], RATE / 2)
    );
    // The fake resamples nearest-sample, so each sample appears twice.
    expect(await read(blob)).toEqual({
      sampleRate: RATE,
      channels: [s(1, 2, 3, 11, 11, 12, 12, 13, 13, 8, 9, 10)],
    });
    expect(replacementDuration).toBeCloseTo(0.6);
  });

  it('puts a mono replacement on both channels of a stereo take', async () => {
    const right = ONE_SECOND.map((n) => -n);
    const { blob } = await replaceAudioSegment(
      await wav([ONE_SECOND, right]),
      0.3,
      0.7,
      await wav([s(11, 12)])
    );
    expect((await read(blob)).channels).toEqual([
      s(1, 2, 3, 11, 12, 8, 9, 10),
      s(-1, -2, -3, 11, 12, -8, -9, -10),
    ]);
  });
});

describe('insertAudio', () => {
  it('inserts the clip at the given time and shifts the rest later', async () => {
    const out = await insertAudio(
      await wav([ONE_SECOND]),
      0.3,
      await wav([s(11, 12)])
    );
    expect((await read(out)).channels).toEqual([
      s(1, 2, 3, 11, 12, 4, 5, 6, 7, 8, 9, 10),
    ]);
  });

  it('returns the clip itself when there is no audio', async () => {
    const clip = await wav([s(11, 12)]);
    expect(await insertAudio(null, 0, clip)).toBe(clip);
  });

  it('returns the clip itself when the audio is empty', async () => {
    const clip = await wav([s(11, 12)]);
    expect(await insertAudio(new Blob([]), 0, clip)).toBe(clip);
  });
});

const LOUD_RATE = 48000;

// ITU BS.1770 reads a full-scale 1 kHz sine in one channel as -3.01 LUFS, so
// normalized to -23 LUFS its peak is -19.99 dB.
const SINE_PEAK_DB = -23 + 3.01;

/** -40 dBFS: quiet, but enough 16-bit steps that rounding doesn't move LUFS. */
const QUIET = 0.01;

/** A sample as it reads back from the 16-bit WAV, which has no -0. */
const pcm16 = (sample: number) =>
  (Math.round(sample * PCM16_SCALE) || 0) / PCM16_SCALE;

/** A 1 kHz sine for `seconds`, then `silence` seconds of zeros. */
function sine(amplitude: number, seconds: number, silence = 0): number[] {
  const tone = Math.round(seconds * LOUD_RATE);
  const length = tone + Math.round(silence * LOUD_RATE);
  return Array.from({ length }, (_, i) =>
    i < tone ? amplitude * Math.sin((2 * Math.PI * 1000 * i) / LOUD_RATE) : 0
  );
}

const peakDb = (samples: number[]) =>
  20 * Math.log10(samples.reduce((a, b) => Math.max(a, Math.abs(b)), 0));

/** The channels normalizeAudio returns, or undefined if it returns none. */
async function normalized(
  channels: number[][],
  startSec?: number,
  endSec?: number
) {
  const out = await normalizeAudio(
    await wav(channels, LOUD_RATE),
    startSec,
    endSec
  );
  return out && (await read(out)).channels;
}

describe('normalizeAudio', () => {
  it('brings a quiet sine to -23 LUFS', async () => {
    const [ch] = (await normalized([sine(QUIET, 3)]))!;
    expect(peakDb(ch)).toBeCloseTo(SINE_PEAK_DB, 1);
  });

  it('adds the loudness of both stereo channels', async () => {
    const tone = sine(QUIET, 3);
    const [left, right] = (await normalized([tone, tone]))!;
    // Two channels measure 3.01 dB louder than one, so each ends 3.01 dB lower.
    expect(peakDb(left)).toBeCloseTo(SINE_PEAK_DB - 3.01, 1);
    expect(peakDb(right)).toBeCloseTo(SINE_PEAK_DB - 3.01, 1);
  });

  it('ignores silence when measuring', async () => {
    const [short] = (await normalized([sine(QUIET, 2, 1)]))!;
    const [long] = (await normalized([sine(QUIET, 2, 5)]))!;
    expect(peakDb(long)).toBeCloseTo(peakDb(short), 5);
  });

  it('measures audio shorter than 400 ms as one block', async () => {
    const [ch] = (await normalized([sine(QUIET, 0.2)]))!;
    expect(peakDb(ch)).toBeCloseTo(SINE_PEAK_DB, 0);
  });

  it('changes only the given range', async () => {
    const [ch] = (await normalized([sine(QUIET, 2)], 1, 2))!;
    expect(ch.slice(0, LOUD_RATE)).toEqual(sine(QUIET, 1).map(pcm16));
    expect(peakDb(ch.slice(LOUD_RATE))).toBeCloseTo(SINE_PEAK_DB, 1);
  });

  it('leaves audio outside the range alone in a float take that exceeds full scale', async () => {
    const outside = new Array(LOUD_RATE).fill(0);
    outside[10] = 2;
    outside[20] = 0.4;
    const out = await normalizeAudio(
      floatWav([...outside, ...sine(QUIET, 1)], LOUD_RATE),
      1,
      2
    );
    const [ch] = (await read(out!)).channels;
    expect(ch[20]).toBe(pcm16(0.4));
    expect(peakDb(ch.slice(LOUD_RATE))).toBeCloseTo(SINE_PEAK_DB, 1);
  });

  it('lowers the gain to keep peaks at -2 dB', async () => {
    // One click in a second of silence measures far below -23 LUFS, so
    // reaching -23 would push the click past 0 dB.
    const click = new Array(LOUD_RATE).fill(0);
    click[LOUD_RATE / 2] = 0.5;
    const [ch] = (await normalized([click]))!;
    expect(peakDb(ch)).toBeCloseTo(-2, 3);
  });

  it('is undefined for silence', async () => {
    expect(await normalized([new Array(LOUD_RATE).fill(0)])).toBeUndefined();
  });
});

describe('normalizeBuffer', () => {
  // TT-7805: beyond stereo only the loudest channel is saved.
  it('sets the gain from the saved channel of a 4-channel take', () => {
    const voice = sine(QUIET, 3);
    const hiss = sine(QUIET / 2, 3);
    const buffer = new FakeAudioBuffer(4, voice.length, LOUD_RATE);
    [hiss, hiss, voice, hiss].forEach((ch, i) =>
      buffer.getChannelData(i).set(ch)
    );
    expect(normalizeBuffer(buffer as unknown as AudioBuffer)).toBeDefined();
    expect(peakDb(Array.from(buffer.getChannelData(2)))).toBeCloseTo(
      SINE_PEAK_DB,
      1
    );
  });

  it('saves the channel it measured when gain on a range changes the loudest', async () => {
    // Channel 0 is loudest overall; 10x gain on second 2 would make channel 1 win.
    const measuredChannel = [...sine(0.12, 1), ...sine(QUIET, 1)];
    const rival = [...new Array(LOUD_RATE).fill(0), ...sine(0.035, 1)];
    const silent = new Array(2 * LOUD_RATE).fill(0);
    const channels = [measuredChannel, rival, silent, silent];
    const buffer = new FakeAudioBuffer(4, 2 * LOUD_RATE, LOUD_RATE);
    channels.forEach((ch, i) => buffer.getChannelData(i).set(ch));
    const audio = buffer as unknown as AudioBuffer;
    const [ch] = (
      await read(
        await audioBufferToWavBlob(audio, {
          channels: normalizeBuffer(audio, 1, 2),
        })
      )
    ).channels;
    expect(ch.slice(0, LOUD_RATE)).toEqual(sine(0.12, 1).map(pcm16));
    expect(peakDb(ch.slice(LOUD_RATE))).toBeCloseTo(SINE_PEAK_DB, 1);
  });

  it('keeps samples above full scale distinct while lowering them', () => {
    const tone = sine(1.2, 1);
    const buffer = new FakeAudioBuffer(1, tone.length, LOUD_RATE);
    buffer.getChannelData(0).set(tone);
    expect(normalizeBuffer(buffer as unknown as AudioBuffer)).toBeDefined();
    const out = buffer.getChannelData(0);
    const loudest = tone.indexOf(Math.max(...tone));
    const gain = out[loudest] / tone[loudest];
    expect(gain).toBeLessThan(1);
    // One gain for every sample: clipping first would flatten the peaks.
    tone.forEach((sample, i) => expect(out[i]).toBeCloseTo(sample * gain, 6));
  });
});
