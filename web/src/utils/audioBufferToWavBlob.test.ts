import {
  audioBufferToWavBlob,
  loudestChannelIndex,
} from './audioBufferToWavBlob';

const WAV_HEADER_BYTES = 44;
const WAV_FORMAT_OFFSET = 20;
const WAV_CHANNELS_OFFSET = 22;
const WAV_BYTE_RATE_OFFSET = 28;
const WAV_BITS_OFFSET = 34;
const PCM_FORMAT = 1;

function buffer(channels: number[][], sampleRate = 48000): AudioBuffer {
  return {
    numberOfChannels: channels.length,
    length: channels[0].length,
    sampleRate,
    getChannelData: (ch: number) => Float32Array.from(channels[ch]),
  } as unknown as AudioBuffer;
}

async function decodeWav(blob: Blob) {
  const view = new DataView(await blob.arrayBuffer());
  return {
    format: view.getUint16(WAV_FORMAT_OFFSET, true),
    channels: view.getUint16(WAV_CHANNELS_OFFSET, true),
    byteRate: view.getUint32(WAV_BYTE_RATE_OFFSET, true),
    bitsPerSample: view.getUint16(WAV_BITS_OFFSET, true),
    samples: Array.from(
      new Int16Array(view.buffer.slice(WAV_HEADER_BYTES) as ArrayBuffer)
    ),
  };
}

describe('loudestChannelIndex', () => {
  it('picks the channel with the most energy', () => {
    expect(
      loudestChannelIndex(
        buffer([
          [0, 0],
          [0.1, -0.1],
          [0.5, -0.5],
          [0, 0],
        ])
      )
    ).toBe(2);
  });

  it('keeps the first channel when all are silent', () => {
    expect(loudestChannelIndex(buffer([[0], [0], [0], [0]]))).toBe(0);
  });
});

describe('audioBufferToWavBlob', () => {
  it('writes a mono take as 16-bit PCM', async () => {
    const wav = await decodeWav(
      await audioBufferToWavBlob(buffer([[0, 0.5, -0.5]], 16000))
    );
    expect(wav.format).toBe(PCM_FORMAT);
    expect(wav.bitsPerSample).toBe(16);
    expect(wav.channels).toBe(1);
    expect(wav.byteRate).toBe(16000 * 2);
    expect(wav.samples).toEqual([0, 0x4000, -0x4000]);
  });

  // TT-7805: 4-channel interface with the voice on channel 3 only.
  it('saves the loudest channel as mono for a 4-channel take', async () => {
    const wav = await decodeWav(
      await audioBufferToWavBlob(
        buffer([
          [0, 0],
          [0, 0],
          [0.5, -0.5],
          [0, 0],
        ])
      )
    );
    expect(wav.channels).toBe(1);
    expect(wav.samples).toEqual([0x4000, -0x4000]);
  });

  it('keeps a stereo take stereo', async () => {
    const wav = await decodeWav(
      await audioBufferToWavBlob(
        buffer(
          [
            [0.25, 0.25],
            [0.5, 0.5],
          ],
          16000
        )
      )
    );
    expect(wav.channels).toBe(2);
    expect(wav.byteRate).toBe(16000 * 2 * 2);
    expect(wav.samples).toEqual([0x2000, 0x4000, 0x2000, 0x4000]);
  });

  it('is empty for an empty buffer', async () => {
    const blob = await audioBufferToWavBlob(buffer([[]]));
    expect(blob.size).toBe(0);
  });
});
