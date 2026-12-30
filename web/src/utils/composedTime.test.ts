import { describe, expect, it } from '@jest/globals';
import {
  composedToOriginalTime,
  type OffsetEntry,
  originalToComposedTime,
} from './composedTime';

// 1-2 is replaced with a 2 second clip, and 5-6 with a half second clip.
const offsetMap: OffsetEntry[] = [
  { composedStart: 1, composedEnd: 3, offset: 1 },
  { composedStart: 6, composedEnd: 6.5, offset: 0.5 },
];

describe('composedToOriginalTime', () => {
  it('leaves the time alone when there are no replacements', () => {
    expect(composedToOriginalTime(4, [])).toBe(4);
  });

  it.each([
    ['before the first replacement', 0.5, 0.5],
    ['at the start of a replacement', 1, 1],
    ['inside a replacement', 2, 1],
    ['at the end of a replacement', 3, 2],
    ['between replacements', 4, 3],
    ['inside a later replacement', 6.25, 5],
    ['after the last replacement', 8, 7.5],
  ])('maps a time %s', (_where, composed, original) => {
    expect(composedToOriginalTime(composed, offsetMap)).toBe(original);
  });
});

describe('originalToComposedTime', () => {
  it('leaves the time alone when there are no replacements', () => {
    expect(originalToComposedTime(4, [])).toBe(4);
  });

  it.each([
    ['before the first replacement', 0.5, 0.5],
    ['at the start of a replacement', 1, 1],
    ['at the end of a replacement', 2, 3],
    ['between replacements', 3, 4],
    ['at the start of a later replacement', 5, 6],
    ['at the end of a later replacement', 6, 6.5],
    ['after the last replacement', 7.5, 8],
  ])('maps a time %s', (_where, original, composed) => {
    expect(originalToComposedTime(original, offsetMap)).toBe(composed);
  });
});
