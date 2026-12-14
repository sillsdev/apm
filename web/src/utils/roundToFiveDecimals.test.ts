import { roundToFiveDecimals } from './roundToFiveDecimals';

describe('roundToFiveDecimals', () => {
  it('keeps zero', () => {
    expect(roundToFiveDecimals(0)).toBe(0);
  });

  it('drops float noise past the fifth decimal', () => {
    expect(roundToFiveDecimals(30.700000001)).toBe(30.7);
    expect(roundToFiveDecimals(0.1 + 0.2)).toBe(0.3);
  });

  it('rounds half up at the fifth decimal', () => {
    expect(roundToFiveDecimals(1.000005)).toBe(1.00001);
    expect(roundToFiveDecimals(1.000004)).toBe(1);
  });

  it('rounds negative values too', () => {
    expect(roundToFiveDecimals(-2.123456)).toBe(-2.12346);
  });
});
