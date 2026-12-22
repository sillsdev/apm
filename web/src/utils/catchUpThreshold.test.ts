/**
 * TT-7913: N is CATCH_UP_THRESHOLD, unless an end-to-end build lowers it.
 */
import {
  CATCH_UP_THRESHOLD,
  isCatchUpBacklog,
  setE2eCatchUpThreshold,
} from './catchUpThreshold';

describe('isCatchUpBacklog (TT-7913)', () => {
  afterEach(() => setE2eCatchUpThreshold(undefined));

  it('takes the catch-up path from N', () => {
    expect(isCatchUpBacklog(CATCH_UP_THRESHOLD - 1)).toBe(false);
    expect(isCatchUpBacklog(CATCH_UP_THRESHOLD)).toBe(true);
  });

  it('uses a lower N only when an e2e build sets one', () => {
    setE2eCatchUpThreshold('2');
    expect(isCatchUpBacklog(2)).toBe(true);
    expect(isCatchUpBacklog(1)).toBe(false);
  });

  it.each(['', '0', '-3', '2.5', 'abc'])(
    'ignores a release build’s empty or a bad value (%p)',
    (value) => {
      setE2eCatchUpThreshold(value);
      expect(isCatchUpBacklog(CATCH_UP_THRESHOLD - 1)).toBe(false);
    }
  );
});
