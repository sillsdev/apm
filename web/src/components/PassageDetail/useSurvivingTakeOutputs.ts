import { useCallback } from 'react';
import type { RecordKeyMap } from '@orbit/records';
import type { MediaFileD, OrgWorkflowStepD } from '../../model';
import { related, remoteIdGuid, useArtifactType } from '../../crud';
import { isAutosaveMedia } from '../../crud/autosaveMedia';
import { parseStepSettings } from '../../crud/stepToolSettings';
import { useOrbitData } from '../../hoc/useOrbitData';
import { useGlobal } from '../../context/useGlobal';
import { ActivityStates } from '../../model/activityStates';
import { VernacularTranscription } from './sourceDependentStepIds';

/** Transcription states reached only once a transcription is submitted. */
const submittedStates: ReadonlySet<string> = new Set([
  ActivityStates.Transcribed,
  ActivityStates.Reviewing,
  ActivityStates.Approved,
  ActivityStates.Done,
  ActivityStates.Synced,
]);

/** Whether a take carries a submitted transcription of its own. */
export function hasSubmittedTranscription(take: MediaFileD): boolean {
  const attrs = take.attributes;
  return (
    Boolean(attrs?.transcription?.trim()) &&
    submittedStates.has(attrs?.transcriptionstate ?? '')
  );
}

type SlugOf = (artifactTypeId: string | null) => string | null | undefined;
type IsVernacular = (m: MediaFileD) => boolean;

/**
 * The vernacular take a passage falls back to once `removedId` is deleted:
 * its highest-numbered other version, preferring a permanent version to an
 * autosave of the same number.
 */
export function survivingTake(
  mediafiles: MediaFileD[],
  passageId: string,
  removedId: string,
  isVernacular: IsVernacular
): MediaFileD | undefined {
  return mediafiles
    .filter(
      (m) =>
        m.id !== removedId &&
        related(m, 'passage') === passageId &&
        isVernacular(m)
    )
    .sort(
      (a, b) =>
        (b.attributes?.versionNumber ?? 0) -
          (a.attributes?.versionNumber ?? 0) ||
        Number(isAutosaveMedia(a)) - Number(isAutosaveMedia(b))
    )[0];
}

/**
 * Artifact slugs of the outputs (clause recordings, translations) built from
 * the take that survives a reset, plus VernacularTranscription when the take
 * itself is transcribed; null when no take survives (TT-7461).
 */
export function survivingTakeOutputSlugs(
  mediafiles: MediaFileD[],
  passageId: string,
  removedId: string,
  isVernacular: IsVernacular,
  slugOf: SlugOf
): ReadonlySet<string> | null {
  const take = survivingTake(mediafiles, passageId, removedId, isVernacular);
  if (!take) return null;
  const slugs = new Set<string>();
  if (hasSubmittedTranscription(take)) slugs.add(VernacularTranscription);
  mediafiles
    .filter((m) => related(m, 'sourceMedia') === take.id)
    .forEach((m) => {
      const slug = slugOf(related(m, 'artifactType') ?? null);
      if (slug) slugs.add(slug);
    });
  return slugs;
}

/** Live data the Record step needs to decide which steps a reset clears. */
export function useSurvivingTakeOutputs() {
  const mediafiles = useOrbitData<MediaFileD[]>('mediafile');
  const [memory] = useGlobal('memory');
  const { slugFromId, IsVernacularMedia } = useArtifactType();

  const outputsOfSurvivingTake = useCallback(
    (passageId: string, removedId: string) =>
      survivingTakeOutputSlugs(
        mediafiles,
        passageId,
        removedId,
        IsVernacularMedia,
        (id) => (id ? slugFromId(id) : null)
      ),
    [mediafiles, IsVernacularMedia, slugFromId]
  );

  // Artifact a BOLD Transcribe step transcribes, from its step settings.
  const transcribeArtifactSlug = useCallback(
    (step: Pick<OrgWorkflowStepD, 'attributes'>) => {
      const tool = parseStepSettings(step.attributes?.tool);
      const settings = parseStepSettings(tool?.settings);
      const id = settings?.artifactTypeId;
      if (typeof id !== 'string' || !id) return null;
      const keyMap = memory?.keyMap as RecordKeyMap | undefined;
      const local = (keyMap && remoteIdGuid('artifacttype', id, keyMap)) || id;
      return slugFromId(local) ?? null;
    },
    [memory?.keyMap, slugFromId]
  );

  return { outputsOfSurvivingTake, transcribeArtifactSlug };
}
