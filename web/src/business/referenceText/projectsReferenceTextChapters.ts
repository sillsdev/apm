import Memory from '@orbit/memory';
import { related } from '../../crud/related';
import { findRecord, findRecords } from '../../crud/tryFindRecord';
import { projDefReferenceTexts } from '../../crud/useProjectDefaults';
import { jsonParam } from '../../utils/jsonParam';
import { chapterFile, passageChapters } from './passageChapters';
import { parseReferenceTexts } from './referenceText';

const projectChapters = (memory: Memory, projectId: string) => {
  const project = findRecord(memory, 'project', projectId);
  const referenceTexts = parseReferenceTexts(
    jsonParam(projDefReferenceTexts, project?.attributes?.defaultParams)
  );
  if (referenceTexts.length === 0) return [];
  const planIds = new Set(
    findRecords(memory, 'plan')
      .filter((p) => related(p, 'project') === projectId)
      .map((p) => p.id)
  );
  const sectionIds = new Set(
    findRecords(memory, 'section')
      .filter((s) => planIds.has(related(s, 'plan')))
      .map((s) => s.id)
  );
  const passages = findRecords(memory, 'passage').filter((p) =>
    sectionIds.has(related(p, 'section'))
  );
  return passageChapters(passages, referenceTexts);
};

/** The Reference Text chapters the projects' passages read, each once. */
export const projectsReferenceTextChapters = (
  memory: Memory,
  projectIds: string[]
) => [
  ...new Map(
    projectIds
      .flatMap((id) => projectChapters(memory, id))
      .map((c) => [chapterFile(c), c])
  ).values(),
];
