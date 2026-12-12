jest.mock('../utils', () => ({ appPath: () => '' }));
jest.mock('./audioDiagnostics', () => ({
  getBlobDiagnostics: jest.fn(),
  logAudioDiagnostic: jest.fn(),
}));

import { convertToFormat } from './convertToWebM';

const OGG = 'audio/ogg;codecs=opus';
let encoded: Blob;

/** Stands in for the opusenc worker: replies with `encoded` for any encode. */
class FakeWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  postMessage() {
    setTimeout(() =>
      this.onmessage?.({
        data: { reply: 'done', values: { 'encoded.ogg': { blob: encoded } } },
      })
    );
  }
  terminate = jest.fn();
}

const g = globalThis as unknown as Record<string, unknown>;
const savedWorker = g.Worker;

beforeEach(() => {
  g.Worker = FakeWorker;
});

afterEach(() => {
  g.Worker = savedWorker;
});

describe('convertToFormat to OGG', () => {
  it('returns the encoded audio', async () => {
    encoded = new Blob(['ogg'], { type: OGG });
    await expect(
      convertToFormat(new Blob(['wav'], { type: 'audio/wav' }), OGG)
    ).resolves.toBe(encoded);
  });

  // The encoder writes nothing for very short clips (TT-6545). Failing lets
  // callers upload the original audio instead of an empty file.
  it('fails when the encoder returns no audio for non-empty input', async () => {
    encoded = new Blob([], { type: OGG });
    await expect(
      convertToFormat(new Blob(['wav'], { type: 'audio/wav' }), OGG)
    ).rejects.toThrow();
  });
});
