import { verseRangeLabel } from './verseRangeLabel';

// Lk 1:75-78 as marked in the TT-7786 reproduction: 1:76 is under a second.
const verses = [
  { start: 27.1, end: 30.7, label: '1:75' },
  { start: 30.7, end: 31.6, label: '1:76' },
  { start: 31.6, end: 36.0, label: '1:77' },
  { start: 36.0, end: 39.5, label: '1:78' },
];

describe('verseRangeLabel', () => {
  it('labels a region with the one verse that starts in it', () => {
    expect(verseRangeLabel({ start: 27.1, end: 30.7 }, verses)).toBe('1:75');
  });

  it('keeps a short verse and the next one when they share a region', () => {
    expect(verseRangeLabel({ start: 30.7, end: 32.4 }, verses)).toBe('1:76-77');
  });

  it('leaves a region that starts mid-verse unlabelled', () => {
    expect(verseRangeLabel({ start: 32.4, end: 36.0 }, verses)).toBe('');
  });

  it('counts a verse starting exactly at the region end as the next region', () => {
    expect(verseRangeLabel({ start: 36.0, end: 39.5 }, verses)).toBe('1:78');
  });

  it('returns an empty label with no verses', () => {
    expect(verseRangeLabel({ start: 0, end: 5 }, [])).toBe('');
  });

  it('ignores rounding noise at the boundaries', () => {
    expect(verseRangeLabel({ start: 30.700000001, end: 31.6 }, verses)).toBe(
      '1:76'
    );
  });
});
