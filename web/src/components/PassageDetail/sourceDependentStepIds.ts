import { OrgWorkflowStepD } from '../../model';
import { ToolSlug } from '../../crud/toolSlug';
import { getTool } from '../../crud/useStepTool';

/** BOLD tools whose output is built from the passage's source recording. */
export const sourceDependentTools: readonly string[] = [
  ToolSlug.CarefulSpeech,
  ToolSlug.PhraseBackTranslate,
  ToolSlug.Transcribe,
];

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
  const recordStep = steps.find((s) => s.id === recordStepId);
  if (!recordStep) return [];
  const recordSeq = recordStep.attributes.sequencenum;
  return steps
    .filter(
      (s) =>
        s.attributes.sequencenum > recordSeq &&
        sourceDependentTools.includes(getTool(s.attributes.tool))
    )
    .map((s) => s.id);
}
