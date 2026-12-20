import { localMediaIdFromPath, localMediaPath } from './localMediaPath';

describe('localMediaIdFromPath', () => {
  it('returns the id a local-media path names', () => {
    expect(localMediaIdFromPath(localMediaPath('temp-key-1'))).toBe(
      'temp-key-1'
    );
  });

  it.each([
    undefined,
    null,
    '',
    'local-media:',
    'C:/media/a.webm',
    'https://x',
  ])('returns undefined for %p', (p) => {
    expect(localMediaIdFromPath(p)).toBeUndefined();
  });
});
