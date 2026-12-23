import { BookName, PassageD, SectionD } from '../../../model';
import { related } from '../../../crud/related';
import { sectionCompare, sectionLabel } from '../../../crud/section';
import { passageCompare, passageRefText } from '../../../crud/passage';
import { passageTypeFromRef } from '../../../control/passageTypeFromRef';
import { PassageTypeEnum } from '../../../model/passageType';

export type SelectSectionRowKind = 'section' | 'passage';

export interface SelectSectionRow {
  id: number;
  recId: string;
  name: string;
  passages: string;
  parentId: string;
  kind: SelectSectionRowKind;
}

export function buildSelectSectionRows(opts: {
  passages: PassageD[];
  sections: SectionD[];
  bookData: BookName[];
  planId: string | undefined;
  isFlat: boolean;
  organizedBy: string;
}): SelectSectionRow[] {
  const { passages, sections, bookData, planId, isFlat, organizedBy } = opts;
  const rowData: SelectSectionRow[] = [];
  let id = 1;
  sections
    .filter((s) => related(s, 'plan') === planId && s.attributes)
    .sort(sectionCompare)
    .forEach((section) => {
      // Only passages with a reference can be chunked, and a section is listed
      // only when it has at least one.
      const sectionPassages = passages
        .filter((ps) => related(ps, 'section') === section.id)
        .filter(
          (ps) =>
            Boolean(ps.attributes?.reference) &&
            passageTypeFromRef(ps.attributes.reference, isFlat) ===
              PassageTypeEnum.PASSAGE
        )
        .sort(passageCompare);
      if (sectionPassages.length === 0) return;
      rowData.push({
        id: id++,
        // section/passage are InitializedRecords here, so `id` is always a
        // defined string — no `?? ''` fallback (which could seed duplicate
        // empty-string keys and break selection mapping).
        recId: section.id,
        // A flat section's book and reference live on its passage.
        name: isFlat
          ? passageRefText(sectionPassages[0], bookData)
          : sectionLabel(section, organizedBy),
        passages: sectionPassages.length.toString(),
        parentId: '',
        kind: 'section',
      });
      // Flat plans are section-only; do not list passage children (TT-6936).
      if (isFlat) return;
      // Infer PassageD (not Passage) so `passage.id` stays a required string.
      sectionPassages.forEach((passage) => {
        rowData.push({
          id: id++,
          recId: passage.id,
          name: passageRefText(passage, bookData),
          passages: '',
          parentId: section.id,
          kind: 'passage',
        });
      });
    });
  return rowData;
}
