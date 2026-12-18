import Memory from '@orbit/memory';
import { Passage, Section } from '../model';
import {
  findFlatSectionRefPassage,
  flatSectionRefPassage,
} from './flatSectionReference';

const passage = (id: string, sequencenum: number, reference?: string) =>
  ({
    type: 'passage',
    id,
    attributes: { sequencenum, reference },
    relationships: { section: { data: { type: 'section', id: 's1' } } },
  }) as unknown as Passage;

const section = {
  type: 'section',
  id: 's1',
  attributes: { sequencenum: 1, name: 'Sec 1' },
  relationships: { plan: { data: { type: 'plan', id: 'pl1' } } },
} as unknown as Section;

const memoryWith = (flat: boolean, passages: Passage[]) =>
  ({
    cache: {
      query: (fn: (q: any) => unknown) =>
        fn({
          findRecord: ({ id }: { id: string }) =>
            id === 'pl1'
              ? { type: 'plan', id: 'pl1', attributes: { flat } }
              : undefined,
          findRecords: (type: string) => (type === 'passage' ? passages : []),
        }),
    },
  }) as unknown as Memory;

describe('flatSectionRefPassage', () => {
  it('returns undefined for a section with no passages', () => {
    expect(flatSectionRefPassage([])).toBeUndefined();
  });

  it('returns undefined when no passage has a reference', () => {
    expect(flatSectionRefPassage([passage('p1', 1, '')])).toBeUndefined();
  });

  // I don't think flat sections are supposed to have multiple passages. But this is the behavior if they were to.
  it('skips an unreferenced passage and takes the first by sequence', () => {
    const p1 = passage('p1', 1, '');
    const p2 = passage('p2', 3, '4:20-29');
    const p3 = passage('p3', 2, '4:10-19');
    expect(flatSectionRefPassage([p2, p1, p3])).toBe(p3);
  });
});

describe('findFlatSectionRefPassage', () => {
  const p1 = passage('p1', 1, '4:10-19');

  it("returns the section's referenced passage in a flat plan", () => {
    expect(findFlatSectionRefPassage(memoryWith(true, [p1]), section)).toBe(p1);
  });

  it('returns undefined in a non-flat plan', () => {
    expect(
      findFlatSectionRefPassage(memoryWith(false, [p1]), section)
    ).toBeUndefined();
  });

  it('returns undefined without a section', () => {
    expect(
      findFlatSectionRefPassage(memoryWith(true, [p1]), undefined)
    ).toBeUndefined();
  });
});
