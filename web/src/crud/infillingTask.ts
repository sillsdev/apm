import { useGlobal } from '../context/useGlobal';
import { MediaFileD } from '../model';
import { useProjectSegmentSave } from '../components/PassageDetail/Internalization/useProjectSegmentSave';
import {
  getSegments,
  NamedRegions,
  updateSegments,
} from '../utils/namedSegments';
import { tryParseJSON } from '../utils/tryParseJson';
import type { AiTask } from '../utils/useAudioAi';
import { findRecord } from './tryFindRecord';

/** The Replace (AI) job saved on a recording, if one is running. */
export function storedInfillingTask(
  media: MediaFileD | undefined
): AiTask | undefined {
  const raw = getSegments(
    NamedRegions.Infilling,
    media?.attributes?.segments || '{}'
  );
  const json = tryParseJSON(raw) as Partial<AiTask> | false;
  if (
    !json ||
    typeof json.taskId !== 'string' ||
    typeof json.startedAt !== 'number'
  )
    return undefined;
  return { taskId: json.taskId, startedAt: json.startedAt };
}

/**
 * Returns a method that saves the running Replace (AI) job on a recording,
 * or clears it when `task` is undefined.
 */
export const useInfillingTaskSave = () => {
  const [memory] = useGlobal('memory');
  const projectSegmentSave = useProjectSegmentSave();

  return async (mediaId: string, task: AiTask | undefined) => {
    // Read it now, so segment changes made since the job started are kept.
    const media = findRecord(memory, 'mediafile', mediaId) as
      MediaFileD | undefined;
    if (!media) return;
    // Clearing an entry that isn't there would add an empty one.
    if (!task && !storedInfillingTask(media)) return;
    const segments = updateSegments(
      NamedRegions.Infilling,
      media.attributes?.segments ?? '',
      task ? JSON.stringify(task) : ''
    );
    await projectSegmentSave({ media, segments });
  };
};
