import { hasAudio } from './hasAudio';

describe('hasAudio', () => {
  it.each([
    ['no blob', undefined, false],
    ['null', null, false],
    ['an empty blob', new Blob([], { type: 'audio/wav' }), false],
    ['a blob with data', new Blob(['x'], { type: 'audio/wav' }), true],
  ])('is %s -> %p', (_name, blob, expected) => {
    expect(hasAudio(blob)).toBe(expected);
  });
});
