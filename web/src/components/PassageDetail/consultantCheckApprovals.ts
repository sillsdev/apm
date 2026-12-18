import type { ArtifactTypeSlug } from '../../crud/artifactTypeSlug';

/** What a passage's stepComplete JSON holds for Consultant Check approvals. */
export interface ConsultantCheckApprovals {
  approved?: unknown;
  /** The vernacular version the approvals were made on. */
  approvedVersion?: unknown;
}

/**
 * The approvals that still count on `latestVersion` of the vernacular.
 * Approvals saved before versions were recorded count as made on version 1.
 */
export function currentApprovals(
  stepComplete: unknown,
  latestVersion: number | undefined
): ArtifactTypeSlug[] {
  if (!stepComplete || typeof stepComplete !== 'object') return [];
  const { approved, approvedVersion } =
    stepComplete as ConsultantCheckApprovals;
  if (!Array.isArray(approved)) return [];
  const madeOn = typeof approvedVersion === 'number' ? approvedVersion : 1;
  return madeOn === (latestVersion ?? 1)
    ? (approved as ArtifactTypeSlug[])
    : [];
}
