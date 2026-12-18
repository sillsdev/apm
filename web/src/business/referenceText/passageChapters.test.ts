import { PassageD } from '../../model';
import { chapterFile, passageChapters } from './passageChapters';
import { ReferenceText } from './referenceText';

const text = (id: string, books: string): ReferenceText => ({
  id,
  name: id,
  englishName: id,
  language: 'eng',
  textDirection: 'ltr',
  license: '',
  books,
});
const bsb = text('BSB', 'JHN LUK');
const t4t = text('eng_t4t', 'JHN');

const passage = (book: string, reference: string) =>
  ({
    id: reference,
    type: 'passage',
    attributes: { book, reference },
  }) as PassageD; // only book and reference are read

describe('passageChapters', () => {
  it('is empty without passages or Reference Texts', () => {
    expect(passageChapters([], [bsb])).toEqual([]);
    expect(passageChapters([passage('JHN', '3:16')], [])).toEqual([]);
  });

  it('lists each chapter a passage spans, for each Reference Text', () => {
    expect(passageChapters([passage('JHN', '3:16-4:2')], [bsb, t4t])).toEqual([
      { id: 'BSB', book: 'JHN', chapter: 3 },
      { id: 'BSB', book: 'JHN', chapter: 4 },
      { id: 'eng_t4t', book: 'JHN', chapter: 3 },
      { id: 'eng_t4t', book: 'JHN', chapter: 4 },
    ]);
  });

  it('lists a chapter once when several passages read it', () => {
    expect(
      passageChapters(
        [passage('JHN', '3:1-8'), passage('JHN', '3:9-21')],
        [bsb]
      )
    ).toEqual([{ id: 'BSB', book: 'JHN', chapter: 3 }]);
  });

  it('skips passages with no range or a book the text lacks', () => {
    expect(
      passageChapters([passage('JHN', '3'), passage('LUK', '2:1')], [t4t])
    ).toEqual([]);
  });
});

describe('chapterFile', () => {
  it('names the chapter as the API does', () => {
    expect(chapterFile({ id: 'BSB', book: 'JHN', chapter: 3 })).toBe(
      'BSB/JHN/3.simple.json'
    );
  });
});
