import { storedDuration } from './storedDuration';

describe('storedDuration', () => {
  it.each([
    [0, 0],
    [-1, 0],
    [Number.NaN, 0],
    [Number.POSITIVE_INFINITY, 0],
    [0.001, 1],
    [0.4, 1],
    [0.999, 1],
    [1, 1],
    [1.9, 1],
    [2, 2],
    [46.7, 46],
  ])('stores %p seconds as %p', (seconds, stored) => {
    expect(storedDuration(seconds)).toBe(stored);
  });
});
