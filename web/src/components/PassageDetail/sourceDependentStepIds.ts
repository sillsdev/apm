import { OrgWorkflowStepD } from '../../model';
import { ArtifactTypeSlug } from '../../crud/artifactTypeSlug';
import { ToolSlug } from '../../crud/toolSlug';
import { getTool } from '../../crud/useStepTool';

/** BOLD tools whose output is built from the passage's source recording. */
export const sourceDependentTools: readonly string[] = [
  ToolSlug.CarefulSpeech,
  ToolSlug.PhraseBackTranslate,
  ToolSlug.Transcribe,
];

/**
 * Marker for "the take itself has a submitted transcription". A transcription
 * step with no artifact type transcribes the vernacular take, not a recording
 * built from it, so this stands in for its output (TT-7461).
 */
export const VernacularTranscription = 'vernacularTranscription';

type StepSource = Pick<OrgWorkflowStepD, 'id'> & {
  attributes: Pick<OrgWorkflowStepD['attributes'], 'sequencenum' | 'tool'>;
};

/**
 * Steps after `recordStepId` that use the source recording, so deleting
 * that recording leaves them with nothing to show (TT-7461).
 */
export function sourceDependentStepIds(
  steps: StepSource[],
  recordStepId: string
): string[] {
  return sourceDependentSteps(steps, recordStepId).map((s) => s.id);
}

function sourceDependentSteps<T extends StepSource>(
  steps: T[],
  recordStepId: string
): T[] {
  const recordStep = steps.find((s) => s.id === recordStepId);
  if (!recordStep) return [];
  const recordSeq = recordStep.attributes.sequencenum;
  return steps.filter(
    (s) =>
      s.attributes.sequencenum > recordSeq &&
      sourceDependentTools.includes(getTool(s.attributes.tool))
  );
}

/** Output artifact a dependent step needs from the source take, if known. */
function neededOutput<T extends StepSource>(
  step: T,
  transcribeArtifactSlug: (step: T) => string | null
): string | null {
  switch (getTool(step.attributes.tool)) {
    case ToolSlug.CarefulSpeech:
      return ArtifactTypeSlug.CarefulSpeech;
    case ToolSlug.PhraseBackTranslate:
      return ArtifactTypeSlug.PhraseBackTranslation;
    case ToolSlug.Transcribe:
      // With no artifact type set, the step transcribes the vernacular take.
      return transcribeArtifactSlug(step) ?? VernacularTranscription;
    default:
      return null;
  }
}

/**
 * Dependent steps a reset of the source recording leaves without data
 * (TT-7461). With no surviving take (`survivingOutputs` null) that is all of
 * them; otherwise those whose output the surviving take doesn't have.
 */
export function dependentStepIdsToClear<T extends StepSource>(
  steps: T[],
  recordStepId: string,
  survivingOutputs: ReadonlySet<string> | null,
  transcribeArtifactSlug: (step: T) => string | null
): string[] {
  return sourceDependentSteps(steps, recordStepId)
    .filter((s) => {
      if (!survivingOutputs) return true;
      const needed = neededOutput(s, transcribeArtifactSlug);
      return !needed || !survivingOutputs.has(needed);
    })
    .map((s) => s.id);
}
