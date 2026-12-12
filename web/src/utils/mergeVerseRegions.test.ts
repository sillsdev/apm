import { mergeVerseRegions } from './mergeVerseRegions';

// Lk 1:75-78 as marked in the TT-7786 reproduction: 1:76 is under a second.
const verses = [
  { start: 27.1, end: 30.7, label: '1:75' },
  { start: 30.7, end: 31.6, label: '1:76' },
  { start: 31.6, end: 36.0, label: '1:77' },
  { start: 36.0, end: 39.5, label: '1:78' },
];
// One silence boundary falls inside 1:77.
const autosegs = [
  { start: 27.1, end: 32.4, label: '' },
  { start: 32.4, end: 39.5, label: '' },
];

describe('mergeVerseRegions', () => {
  it('keeps every verse label when a short verse shares a region (TT-7786)', () => {
    const labels = mergeVerseRegions(autosegs, verses, 1.5).map((r) => r.label);
    expect(labels.join(' ')).toContain('1:76-77');
    expect(labels).toContain('1:78');
  });

  it('keeps each verse boundary when verses are long enough', () => {
    const merged = mergeVerseRegions(autosegs, verses, 0.5);
    expect(merged.map((r) => r.label)).toEqual([
      '1:75',
      '1:76',
      '1:77',
      '',
      '1:78',
    ]);
    expect(merged.map((r) => r.start)).toEqual([27.1, 30.7, 31.6, 32.4, 36]);
  });

  it('returns the auto segments when there are no verses', () => {
    expect(mergeVerseRegions(autosegs, [], 1)).toBe(autosegs);
  });

  it('returns the verses when there are no auto segments', () => {
    expect(mergeVerseRegions([], verses, 1)).toBe(verses);
  });
});
