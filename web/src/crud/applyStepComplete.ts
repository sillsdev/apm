import { OrgWorkflowStepD, StepComplete } from '../model';

/** The parts of an org workflow step that stepsCompleteThrough reads. */
export type StepCompleteSource = Pick<OrgWorkflowStepD, 'id'> & {
  attributes: Pick<OrgWorkflowStepD['attributes'], 'sequencenum' | 'name'>;
};

/** Immutable update of one step in the passage completed list. */
export function applyStepComplete(
  completed: StepComplete[],
  remoteStepId: string,
  complete: boolean,
  name: string
): StepComplete[] {
  const idx = completed.findIndex((s) => s.stepid === remoteStepId);
  if (idx >= 0) {
    const cur = completed[idx];
    if (cur.complete === complete && cur.name === name) return completed;
    const next = completed.slice();
    next[idx] = { ...cur, complete, name };
    return next;
  }
  return [...completed, { stepid: remoteStepId, complete, name }];
}

/** Steps that "complete through" must leave as they are. */
export interface BlockedSteps {
  isBlocked: (stepId: string) => boolean;
  /** The passage's saved list, whose entry a blocked step keeps. */
  base: StepComplete[];
}

/**
 * Mark every org workflow step through `stepId` (inclusive) complete, except
 * blocked steps, which keep their saved entry or stay absent.
 * Returns undefined when `stepId` is not one of `steps`, so the caller skips
 * the write instead of saving an empty list that clears every step.
 */
export function stepsCompleteThrough(
  steps: StepCompleteSource[],
  stepId: string,
  remoteStepIdOf: (id: string) => string,
  blocked?: BlockedSteps
): StepComplete[] | undefined {
  if (!steps.some((s) => s.id === stepId)) return undefined;
  const sorted = [...steps].sort(
    (a, b) => a.attributes.sequencenum - b.attributes.sequencenum
  );
  const completed: StepComplete[] = [];
  for (const step of sorted) {
    const stepid = remoteStepIdOf(step.id);
    if (blocked?.isBlocked(step.id)) {
      const saved = blocked.base.find((s) => s.stepid === stepid);
      if (saved) completed.push(saved);
    } else {
      completed.push({ stepid, complete: true, name: step.attributes.name });
    }
    if (step.id === stepId) break;
  }
  return completed;
}
