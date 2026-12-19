import { Section, Passage } from '../../../model';

/** One selected item in the chunk grid: a section row or a passage row. */
export interface IInfo {
  secNum: number;
  section: Section;
  passage: Passage | undefined;
}
