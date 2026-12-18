import {
  CHUNK_HEADER_BYTES,
  CHUNK_SIZE_OFFSET,
  FMT_ID,
  OPUS_ESTIMATE_HEADROOM,
  OPUS_MONO_BYTES_PER_SECOND,
  RECORD_PCM16_BYTES_PER_SECOND,
  RIFF_HEADER_BYTES,
  RIFF_ID,
  WAVE_ID,
  estimatedLiveWavBytes,
  estimatedOpusBytes,
  wavChannelCount,
} from './mediaRecordSize';
import { editorWav, wavBlob } from './__tests__/wavBlob';

const WAV_HEADER_BYTES = 44;

describe('estimatedOpusBytes', () => {
  it('prices mono at 64 kbps plus headroom', () => {
    expect(estimatedOpusBytes(60, 1)).toBe(
      60 * OPUS_MONO_BYTES_PER_SECOND * OPUS_ESTIMATE_HEADROOM
    );
    expect(estimatedOpusBytes(60, 1)).toBeCloseTo(552_000);
  });

  it('prices a take the 5% estimate called 29.12 MB at least as high as its 31.29 MB encode', () => {
    const seconds = 29.12e6 / (OPUS_MONO_BYTES_PER_SECOND * 1.05);
    expect(estimatedOpusBytes(seconds, 1)).toBeGreaterThanOrEqual(31.29e6);
  });

  it('prices a 57 minute mono take over a 30 MB limit', () => {
    const estimated = estimatedOpusBytes(57 * 60, 1);
    expect(estimated / 1_000_000).toBeCloseTo(31.46, 2);
    expect(estimated).toBeGreaterThan(30 * 1_000_000);
  });

  it('prices stereo at 96 kbps, 1.5 times mono', () => {
    expect(estimatedOpusBytes(60, 2)).toBeCloseTo(
      estimatedOpusBytes(60, 1) * 1.5
    );
  });

  it('encodes more than two channels as stereo', () => {
    expect(estimatedOpusBytes(60, 6)).toBe(estimatedOpusBytes(60, 2));
  });

  it('is zero for no audio', () => {
    expect(estimatedOpusBytes(0, 1)).toBe(0);
    expect(estimatedOpusBytes(-1, 2)).toBe(0);
  });
});

describe('estimatedLiveWavBytes', () => {
  it('prices a live take at the 16-bit file the recorder will write', () => {
    expect(estimatedLiveWavBytes(10, 1)).toBe(
      10 * RECORD_PCM16_BYTES_PER_SECOND
    );
    expect(estimatedLiveWavBytes(10, 2)).toBe(
      2 * 10 * RECORD_PCM16_BYTES_PER_SECOND
    );
    expect(estimatedLiveWavBytes(0, 1)).toBe(0);
  });

  it('matches the size of a recorder take', async () => {
    const take = await editorWav(1, 48_000);
    const seconds = 8 / 48_000;
    expect(take.size - WAV_HEADER_BYTES).toBe(
      estimatedLiveWavBytes(seconds, 1)
    );
  });
});

describe('wavChannelCount', () => {
  it('reads a mono recorder take', async () => {
    expect(await wavChannelCount(await editorWav(1, 48_000))).toBe(1);
  });

  it('reads a stereo 44.1 kHz WAV from an edited mp3', async () => {
    expect(await wavChannelCount(await editorWav(2, 44_100))).toBe(2);
  });

  it('counts a file that is not a WAV as mono', async () => {
    expect(
      await wavChannelCount(
        new Blob([new Uint8Array(64)], { type: 'audio/mpeg' })
      )
    ).toBe(1);
    expect(await wavChannelCount(new Blob())).toBe(1);
  });

  it('reads fmt after a JUNK chunk instead of at a fixed offset', async () => {
    expect(await wavChannelCount(wavBlob({ junk: 4, channels: 2 }))).toBe(2);
    expect(await wavChannelCount(wavBlob({ junk: 5, channels: 2 }))).toBe(2);
  });

  it('counts truncated and malformed headers as mono', async () => {
    const file = (bytes: Uint8Array<ArrayBuffer>) =>
      wavChannelCount(new Blob([bytes], { type: 'audio/wav' }));
    expect(await file(new Uint8Array(RIFF_HEADER_BYTES - 1))).toBe(1);

    const notWave = new Uint8Array(RIFF_HEADER_BYTES);
    new DataView(notWave.buffer).setUint32(0, RIFF_ID, false);
    expect(await file(notWave)).toBe(1);

    const overrun = new Uint8Array(RIFF_HEADER_BYTES + CHUNK_HEADER_BYTES);
    const view = new DataView(overrun.buffer);
    view.setUint32(0, RIFF_ID, false);
    view.setUint32(8, WAVE_ID, false);
    view.setUint32(RIFF_HEADER_BYTES, FMT_ID, false);
    view.setUint32(RIFF_HEADER_BYTES + CHUNK_SIZE_OFFSET, 100, true);
    expect(await file(overrun)).toBe(1);

    expect(await wavChannelCount(wavBlob({ fmtSize: 4, channels: 2 }))).toBe(1);
    expect(await wavChannelCount(wavBlob({ channels: 0 }))).toBe(1);
  });
});
