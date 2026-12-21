import { getAllMediaRecs } from '../../crud/media';
import { ArtifactTypeSlug } from '../../crud/artifactTypeSlug';
import { useArtifactType } from '../../crud/useArtifactType';
import { parseStepSettings } from '../../crud/stepToolSettings';
import { useGlobal } from '../../context/useGlobal';
import type {
  StepSource,
  TranscriptionTypeOf,
} from './dependentStepIdsToClear';
import { survivingTakeOutputSlugs } from './survivingTakeOutputSlugs';

/** What the Record step needs to decide which steps a reset clears. */
export function useSurvivingTakeOutputs() {
  const [memory] = useGlobal('memory');
  const { slugFromId } = useArtifactType();

  // Read once, when the user resets, so a one-off cache query is enough.
  const outputsOfSurvivingTake = (passageId: string, removedId: string) =>
    survivingTakeOutputSlugs(
      getAllMediaRecs(passageId, memory),
      removedId,
      slugFromId
    );

  // A step with no artifact type transcribes the vernacular take itself,
  // as PassageDetailGrids renders it.
  const transcriptionTypeOf: TranscriptionTypeOf = (step: StepSource) => {
    const tool = parseStepSettings(step.attributes.tool);
    const id = parseStepSettings(tool?.settings)?.artifactTypeId;
    return typeof id === 'string' && id
      ? slugFromId(id)
      : ArtifactTypeSlug.Vernacular;
  };

  return { outputsOfSurvivingTake, transcriptionTypeOf };
}
