import type { IRow } from '../../context/PassageDetailContext';
import { ArtifactTypeSlug } from '../../crud/artifactTypeSlug';
import { related } from '../../crud/related';
import { ToolSlug } from '../../crud/toolSlug';
import { getTool } from '../../crud/useStepTool';
import type { MediaFileD, OrgWorkflowStepD } from '../../model';

const backTranslationTypes = [
  ArtifactTypeSlug.PhraseBackTranslation,
  ArtifactTypeSlug.WholeBackTranslation,
];

type CheckStep = Pick<OrgWorkflowStepD, 'id'> & {
  attributes: Pick<OrgWorkflowStepD['attributes'], 'tool'>;
};

type OrderedCheckStep = CheckStep & {
  attributes: Pick<OrgWorkflowStepD['attributes'], 'sequencenum'>;
};

/** A step whose tool can't be parsed has nothing to review. */
export function stepToolSlug(jsonTool: string | undefined): string {
  try {
    return getTool(jsonTool) as string;
  } catch {
    return '';
  }
}

/** The artifact types a Consultant Check reviews, in tab order. */
export function consultantCheckItems(tools: string[]): ArtifactTypeSlug[] {
  const items: ArtifactTypeSlug[] = [];
  const add = (...slugs: ArtifactTypeSlug[]) => {
    if (!items.includes(slugs[0])) items.unshift(...slugs);
  };
  for (const tool of tools) {
    if (tool === ToolSlug.Record) add(ArtifactTypeSlug.Vernacular);
    else if (tool === ToolSlug.PhraseBackTranslate)
      add(ArtifactTypeSlug.PhraseBackTranslation);
    else if (tool === ToolSlug.WholeBackTranslate)
      add(ArtifactTypeSlug.WholeBackTranslation);
    else if (tool === ToolSlug.Community)
      add(ArtifactTypeSlug.Retell, ArtifactTypeSlug.QandA);
  }
  return items;
}

/**
 * The vernacular version whose `item` artifacts are reviewed: the latest, or
 * for a back translation it lacks, the newest earlier version that has one.
 */
export function reviewSourceMedia(
  rowData: IRow[],
  item: ArtifactTypeSlug
): MediaFileD | undefined {
  const latest = rowData[0]?.mediafile as MediaFileD | undefined;
  if (!latest || !backTranslationTypes.includes(item)) return latest;
  const sourceIds = new Set(
    rowData
      .filter((r) => r.artifactTypeSlug === item)
      .map((r) => related(r.mediafile, 'sourceMedia') as string)
  );
  if (sourceIds.has(latest.id)) return latest;
  const earlier = rowData
    .filter((r) => r.isVernacular && sourceIds.has(r.mediafile.id))
    .map((r) => r.mediafile as MediaFileD)
    .sort((a, b) => b.attributes.versionNumber - a.attributes.versionNumber);
  return earlier[0] ?? latest;
}

/** Whether `item` can only be reviewed against an earlier vernacular. */
export function isPriorVersionReview(
  rowData: IRow[],
  item: ArtifactTypeSlug
): boolean {
  return reviewSourceMedia(rowData, item) !== rowData[0]?.mediafile;
}

const toolOf = (step: CheckStep) => stepToolSlug(step.attributes?.tool);

/** The first item a Consultant Check can only review on an earlier vernacular. */
export function priorVersionCheckItem(
  steps: CheckStep[],
  rowData: IRow[]
): ArtifactTypeSlug | undefined {
  return consultantCheckItems(steps.map(toolOf)).find((item) =>
    isPriorVersionReview(rowData, item)
  );
}

/** A Consultant Check can't be completed on a back translation of an earlier version. */
export function isConsultantCheckBlocked(
  stepId: string,
  steps: CheckStep[],
  rowData: IRow[]
): boolean {
  const step = steps.find((s) => s.id === stepId);
  if (!step || toolOf(step) !== ToolSlug.ConsultantCheck) return false;
  return priorVersionCheckItem(steps, rowData) !== undefined;
}

/** The blocked Consultant Check that "complete through `stepId`" passes over. */
export function completeThroughBlockedStep<T extends OrderedCheckStep>(
  stepId: string,
  steps: T[],
  rowData: IRow[]
): T | undefined {
  const sorted = [...steps].sort(
    (a, b) => a.attributes.sequencenum - b.attributes.sequencenum
  );
  const end = sorted.findIndex((s) => s.id === stepId);
  return sorted
    .slice(0, end + 1)
    .find((s) => isConsultantCheckBlocked(s.id, steps, rowData));
}

/** Fills the consultantCheck.priorVersion warning for `item`. */
export function priorVersionMessage(
  template: string,
  rowData: IRow[],
  item: ArtifactTypeSlug
): string {
  const version = (media: MediaFileD | undefined) =>
    String(media?.attributes.versionNumber);
  return template
    .replace('{0}', version(reviewSourceMedia(rowData, item)))
    .replace('{1}', version(rowData[0]?.mediafile as MediaFileD | undefined));
}
