import { Passage, Section } from '../../../model';
import { takesOwnSegment } from './takesOwnSegment';
import { IInfo } from './useFullReference';

const sec = (id: string) => ({ id }) as Section;
const psg = (id: string) => ({ id }) as Passage;
const row = (sectionId: string, passageId?: string): IInfo => ({
  secNum: 0,
  section: sec(sectionId),
  passage: passageId ? psg(passageId) : undefined,
});

describe('takesOwnSegment', () => {
  it('gives every passage row its own segment', () => {
    const info = [row('s1'), row('s1', 'p1'), row('s1', 'p2')];
    expect(takesOwnSegment(info, 1)).toBe(true);
    expect(takesOwnSegment(info, 2)).toBe(true);
  });

  it('treats a section row with selected passages as a header', () => {
    const info = [row('s1'), row('s1', 'p1')];
    expect(takesOwnSegment(info, 0)).toBe(false);
  });

  it('gives a section row with no selected passages its own segment', () => {
    const info = [row('s1'), row('s2')];
    expect(takesOwnSegment(info, 0)).toBe(true);
    expect(takesOwnSegment(info, 1)).toBe(true);
  });

  it('handles mixed rows', () => {
    const info = [row('s1'), row('s2'), row('s2', 'p2'), row('s3', 'p3')];
    expect(info.map((_, i) => takesOwnSegment(info, i))).toEqual([
      true,
      false,
      true,
      true,
    ]);
  });
});
