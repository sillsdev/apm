import {
  type DownloadCloudMediaToLocalBlobResult,
  downloadCloudMediaToLocalBlob,
} from '../utils/downloadCloudMediaToLocalBlob';
import { isLocalMediaMissing } from '../utils/isLocalMediaMissing';
import { localMediaPath } from '../utils/localMediaPath';
import type { ErrorReporter } from '../utils/logErrorService';
import type { MediafileProject } from './mediafileProject';
import { runOncePerKey } from './runOncePerKey';

export interface SaveStreamedMediaProps extends MediafileProject {
  /** The url the take streamed from, so the save asks the server nothing. */
  audioUrl: string;
  /** Where the device copy may already be (`localMediaBlobIds`). */
  blobIds: string[];
  reporter: ErrorReporter;
}

/** Saves a streamed take's device copy unless the device has one; a second
 *  player saving the same take joins the first download. */
export const saveStreamedMedia = (
  props: SaveStreamedMediaProps
): Promise<DownloadCloudMediaToLocalBlobResult> => {
  const { mediafileId, projectId, audioUrl, blobIds, reporter } = props;
  return runOncePerKey(mediafileId, async () => {
    if (!(await isLocalMediaMissing(blobIds, reporter)))
      return { ok: true, path: localMediaPath(mediafileId) };
    return downloadCloudMediaToLocalBlob({
      mediafileId,
      projectId,
      audioUrl,
      reporter,
    });
  });
};
