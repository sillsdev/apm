import { isUserFixableMicError } from './isUserFixableMicError';

const named = (name: string) => {
  const err = new Error('mic');
  err.name = name;
  return err;
};

describe('isUserFixableMicError', () => {
  it.each([
    'NotAllowedError',
    'PermissionDeniedError',
    'SecurityError',
    'NotFoundError',
    'DevicesNotFoundError',
    'NotReadableError',
    'TrackStartError',
    'OverconstrainedError',
  ])('is true for %s', (name) => {
    expect(isUserFixableMicError(named(name))).toBe(true);
  });

  it('is true for a DOMException the browser throws', () => {
    expect(
      isUserFixableMicError(new DOMException('denied', 'NotAllowedError'))
    ).toBe(true);
  });

  it.each([
    ['an unexpected error', new Error('boom')],
    ['an AbortError', named('AbortError')],
    ['a TypeError', new TypeError('bad constraints')],
    ['a string', 'NotAllowedError'],
    ['undefined', undefined],
  ])('is false for %s', (_name, err) => {
    expect(isUserFixableMicError(err)).toBe(false);
  });
});
