import { mergeVerseLabels } from './mergeVerseLabels';

describe('mergeVerseLabels', () => {
  it('joins two verses into a range', () => {
    expect(mergeVerseLabels('1:67', '1:68')).toBe('1:67-68');
  });

  it('extends an existing range with the next verse', () => {
    expect(mergeVerseLabels('1:67-68', '1:69')).toBe('1:67-69');
  });

  it('joins two ranges', () => {
    expect(mergeVerseLabels('1:67-68', '1:69-70')).toBe('1:67-70');
  });

  it('keeps both chapters when the merge crosses a chapter', () => {
    expect(mergeVerseLabels('1:80', '2:1')).toBe('1:80-2:1');
  });

  it('keeps partial-verse letters', () => {
    expect(mergeVerseLabels('1:3a', '1:3b')).toBe('1:3a-3b');
  });

  it('uses the other label when one side is empty', () => {
    expect(mergeVerseLabels('', '1:68')).toBe('1:68');
    expect(mergeVerseLabels('1:67', '')).toBe('1:67');
    expect(mergeVerseLabels('  ', '  ')).toBe('');
  });

  it('does not repeat a label merged with itself', () => {
    expect(mergeVerseLabels('1:67', '1:67')).toBe('1:67');
  });

  it('keeps both labels when one is not a verse reference', () => {
    expect(mergeVerseLabels('Intro', '1:1')).toBe('Intro, 1:1');
    expect(mergeVerseLabels('1:1', 'Outro')).toBe('1:1, Outro');
    expect(mergeVerseLabels('1:1-2-3', '1:4')).toBe('1:1-2-3, 1:4');
  });
});
