import { buildSelectSectionRows } from './buildSelectSectionRows';
import { BookName, PassageD, SectionD } from '../../../model';

const section = (
  id: string,
  sequencenum: number,
  planId = 'plan-1'
): SectionD =>
  ({
    type: 'section',
    id,
    attributes: { sequencenum, name: `Section ${sequencenum}` },
    relationships: { plan: { data: { type: 'plan', id: planId } } },
  }) as SectionD;

const passage = (
  id: string,
  sectionId: string,
  sequencenum: number,
  reference = '1:1'
): PassageD =>
  ({
    type: 'passage',
    id,
    attributes: { sequencenum, reference, book: 'GEN' },
    relationships: { section: { data: { type: 'section', id: sectionId } } },
  }) as PassageD;

describe('buildSelectSectionRows', () => {
  const organizedBy = 'Section';

  it('omits passage rows when isFlat (TT-6936)', () => {
    const rows = buildSelectSectionRows({
      sections: [section('s1', 1)],
      passages: [passage('p1', 's1', 1), passage('p2', 's1', 2)],
      bookData: [],
      planId: 'plan-1',
      isFlat: true,
      organizedBy,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].recId).toBe('s1');
    expect(rows[0].parentId).toBe('');
    expect(rows[0].passages).toBe('2');
    expect(rows[0].kind).toBe('section');
  });

  it('labels a flat section by its passage reference (TT-6936)', () => {
    const rows = buildSelectSectionRows({
      sections: [section('s1', 1), section('s2', 2)],
      passages: [passage('p1', 's1', 1, '4:1-13'), passage('p2', 's2', 1, '')],
      bookData: [{ code: 'GEN', abbr: 'Gen' } as BookName],
      planId: 'plan-1',
      isFlat: true,
      organizedBy,
    });
    // s2's passage has no reference, so s2 is not listed
    expect(rows.map((r) => r.name)).toEqual(['Gen 4:1-13']);
  });

  it.each([true, false])(
    'omits a section with no referenced passages (flat: %s)',
    (isFlat) => {
      const rows = buildSelectSectionRows({
        sections: [section('s1', 1), section('s2', 2)],
        passages: [
          passage('p1', 's1', 1, '4:1-13'),
          passage('p2', 's2', 1, ''),
        ],
        bookData: [],
        planId: 'plan-1',
        isFlat,
        organizedBy,
      });
      expect(rows.map((r) => r.recId)).toEqual(isFlat ? ['s1'] : ['s1', 'p1']);
    }
  );

  it('omits a non-flat passage with no reference', () => {
    const rows = buildSelectSectionRows({
      sections: [section('s1', 1)],
      passages: [passage('p1', 's1', 1, ''), passage('p2', 's1', 2, '4:1-13')],
      bookData: [],
      planId: 'plan-1',
      isFlat: false,
      organizedBy,
    });
    expect(rows.map((r) => r.recId)).toEqual(['s1', 'p2']);
    expect(rows[0].passages).toBe('1');
  });

  it('labels a non-flat section by its name', () => {
    const rows = buildSelectSectionRows({
      sections: [section('s1', 1)],
      passages: [passage('p1', 's1', 1, '4:1-13')],
      bookData: [],
      planId: 'plan-1',
      isFlat: false,
      organizedBy,
    });
    expect(rows[0].name).toBe('Section 1');
  });

  it('includes passage children when not flat', () => {
    const rows = buildSelectSectionRows({
      sections: [section('s1', 1)],
      passages: [passage('p1', 's1', 1), passage('p2', 's1', 2)],
      bookData: [],
      planId: 'plan-1',
      isFlat: false,
      organizedBy,
    });
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.recId)).toEqual(['s1', 'p1', 'p2']);
    expect(rows.map((r) => r.kind)).toEqual(['section', 'passage', 'passage']);
    expect(rows[1].parentId).toBe('s1');
    expect(rows[2].parentId).toBe('s1');
  });

  it('ignores BOOK passages without creating title rows', () => {
    const rows = buildSelectSectionRows({
      sections: [section('s1', 1)],
      passages: [passage('book', 's1', 0, 'BOOK'), passage('p1', 's1', 1)],
      bookData: [],
      planId: 'plan-1',
      isFlat: false,
      organizedBy,
    });
    expect(rows.map((row) => row.recId)).toEqual(['s1', 'p1']);
    expect(rows.map((row) => row.kind)).toEqual(['section', 'passage']);
  });
});
