import { OrgWorkflowStepD } from '../../model';
import { ArtifactTypeSlug } from '../../crud/artifactTypeSlug';
import { ToolSlug } from '../../crud/toolSlug';
import { getTool } from '../../crud/useStepTool';

export type StepSource = Pick<OrgWorkflowStepD, 'id'> & {
  attributes: Pick<OrgWorkflowStepD['attributes'], 'sequencenum' | 'tool'>;
};

/** Artifact type a Transcribe step transcribes; vernacular is stated, not assumed. */
export type TranscriptionTypeOf = (step: StepSource) => ArtifactTypeSlug;

type NeededOutput = (
  step: StepSource,
  transcriptionTypeOf: TranscriptionTypeOf
) => string;

/** BOLD tools built from the source recording, and the output each needs. */
const outputNeededByTool: Partial<Record<string, NeededOutput>> = {
  [ToolSlug.CarefulSpeech]: () => ArtifactTypeSlug.CarefulSpeech,
  [ToolSlug.PhraseBackTranslate]: () => ArtifactTypeSlug.PhraseBackTranslation,
  [ToolSlug.Transcribe]: (step, transcriptionTypeOf) =>
    transcriptionTypeOf(step),
};

/**
 * Steps after the Record step that a reset of the source recording leaves
 * without data (TT-7461). `survivingOutputs` null means no take survives.
 */
export function dependentStepIdsToClear(
  steps: StepSource[],
  recordStepId: string,
  survivingOutputs: ReadonlySet<string> | null,
  transcriptionTypeOf: TranscriptionTypeOf
): string[] {
  const recordStep = steps.find((s) => s.id === recordStepId);
  if (!recordStep) return [];
  const recordSeq = recordStep.attributes.sequencenum;
  return steps
    .filter((s) => {
      const neededOutput = outputNeededByTool[getTool(s.attributes.tool)];
      return (
        s.attributes.sequencenum > recordSeq &&
        neededOutput !== undefined &&
        !survivingOutputs?.has(neededOutput(s, transcriptionTypeOf))
      );
    })
    .map((s) => s.id);
}
