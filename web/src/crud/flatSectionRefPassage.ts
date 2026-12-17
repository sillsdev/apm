import Memory from '@orbit/memory';
import { Passage, Section } from '../model';
import { passageCompare } from './passage';
import { passagesForSection } from './passagesForSection';
import { related } from './related';
import { findRecord } from './tryFindRecord';

/** The passage holding a flat-plan section's book and reference: its first
 * passage (by sequence) that has a reference. */
export function flatSectionRefPassage<T extends Passage>(
  passages: T[]
): T | undefined {
  return passages
    .filter((p) => Boolean(p.attributes?.reference))
    .sort(passageCompare)[0];
}

/** The passage holding the section's reference when it is in a flat plan;
 * undefined for a section in a non-flat plan. */
export function findFlatSectionRefPassage(
  memory: Memory,
  section: Section | undefined
): Passage | undefined {
  if (!section?.id) return undefined;
  const plan = findRecord(memory, 'plan', related(section, 'plan'));
  if (!plan?.attributes?.flat) return undefined;
  return flatSectionRefPassage(passagesForSection(memory, section.id));
}
