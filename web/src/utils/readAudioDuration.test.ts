import { readAudioDuration } from './readAudioDuration';

type FakeAudio = {
  duration: number;
  preload: string;
  src: string;
  onloadedmetadata: (() => void) | null;
  onerror: (() => void) | null;
  removeAttribute: jest.Mock;
};

let created: FakeAudio[] = [];
const g = globalThis as unknown as Record<string, unknown>;
const saved = {
  Audio: g.Audio,
  create: URL.createObjectURL,
  revoke: URL.revokeObjectURL,
};
const revoke = jest.fn();

beforeEach(() => {
  created = [];
  g.Audio = function FakeAudioCtor() {
    const a: FakeAudio = {
      duration: Number.NaN,
      preload: '',
      src: '',
      onloadedmetadata: null,
      onerror: null,
      removeAttribute: jest.fn(),
    };
    created.push(a);
    return a;
  };
  URL.createObjectURL = () => 'blob:take';
  URL.revokeObjectURL = revoke;
  jest.useFakeTimers();
});

afterEach(() => {
  g.Audio = saved.Audio;
  URL.createObjectURL = saved.create;
  URL.revokeObjectURL = saved.revoke;
  jest.useRealTimers();
});

const blob = new Blob(['x'], { type: 'audio/wav' });

describe('readAudioDuration', () => {
  it('resolves the length the browser reads from the metadata', async () => {
    const pending = readAudioDuration(blob);
    created[0].duration = 0.4;
    created[0].onloadedmetadata?.();
    await expect(pending).resolves.toBe(0.4);
    expect(revoke).toHaveBeenCalledWith('blob:take');
  });

  it.each([
    ['an unbounded stream', Number.POSITIVE_INFINITY],
    ['no length', Number.NaN],
    ['zero length', 0],
  ])('resolves 0 for %s', async (_name, duration) => {
    const pending = readAudioDuration(blob);
    created[0].duration = duration;
    created[0].onloadedmetadata?.();
    await expect(pending).resolves.toBe(0);
  });

  it('resolves 0 when the file cannot be read', async () => {
    const pending = readAudioDuration(blob);
    created[0].onerror?.();
    await expect(pending).resolves.toBe(0);
  });

  it('resolves 0 when the browser never answers', async () => {
    const pending = readAudioDuration(blob);
    jest.runAllTimers();
    await expect(pending).resolves.toBe(0);
  });
});
