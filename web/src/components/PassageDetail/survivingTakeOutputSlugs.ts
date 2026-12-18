import type { MediaFileD } from '../../model';
import { related } from '../../crud/related';
import { isAutosaveMedia } from '../../crud/autosaveMedia';
import { ArtifactTypeSlug } from '../../crud/artifactTypeSlug';
import { ActivityStates } from '../../model/activityStates';

/** Transcription states reached only once a transcription is submitted. */
const submittedStates: ReadonlySet<string> = new Set([
  ActivityStates.Transcribed,
  ActivityStates.Reviewing,
  ActivityStates.Approved,
  ActivityStates.Done,
  ActivityStates.Synced,
]);

/** Whether a take carries a submitted transcription of its own. */
function hasSubmittedTranscription(take: MediaFileD): boolean {
  const attrs = take.attributes;
  return (
    Boolean(attrs?.transcription?.trim()) &&
    submittedStates.has(attrs?.transcriptionstate ?? '')
  );
}

type SlugOf = (artifactTypeId: string | null) => string;

/**
 * Artifact slugs built from the take a reset leaves, plus Vernacular when the
 * take itself is transcribed; null when no take survives (TT-7461).
 * `passageMedia` is newest first, as `getAllMediaRecs` returns it.
 */
export function survivingTakeOutputSlugs(
  passageMedia: MediaFileD[],
  removedId: string,
  slugOf: SlugOf
): ReadonlySet<string> | null {
  const takes = passageMedia.filter(
    (m) => m.id !== removedId && !related(m, 'artifactType')
  );
  // A permanent version wins over an autosave with the same number.
  const take =
    takes.find(
      (m) =>
        m.attributes?.versionNumber === takes[0]?.attributes?.versionNumber &&
        !isAutosaveMedia(m)
    ) ?? takes[0];
  if (!take) return null;
  const slugs = new Set<string>();
  if (hasSubmittedTranscription(take)) slugs.add(ArtifactTypeSlug.Vernacular);
  passageMedia
    .filter((m) => related(m, 'sourceMedia') === take.id)
    .forEach((m) => slugs.add(slugOf(related(m, 'artifactType'))));
  return slugs;
}
