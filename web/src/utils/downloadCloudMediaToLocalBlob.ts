import { loadBlobAsync } from './loadBlob';
import { putCloudBackedLocalMediaBlobIfAbsent } from './localMediaBlobStore';
import { localMediaPath } from './localMediaPath';
import { logError, Severity, type ErrorReporter } from './logErrorService';

export interface DownloadCloudMediaToLocalBlobProps {
  mediafileId: string;
  projectId: string;
  audioUrl: string;
  reporter: ErrorReporter;
  cancelled?: () => boolean;
}

export interface DownloadCloudMediaToLocalBlobResult {
  ok: boolean;
  path: string;
}

/** The caller checks for an existing blob first, to spare a url request. A
 *  failure returns `ok: false` with the cloud url, which still plays; it is
 *  reported, since offline prep then leaves the file missing. */
export const downloadCloudMediaToLocalBlob = async (
  props: DownloadCloudMediaToLocalBlobProps
): Promise<DownloadCloudMediaToLocalBlobResult> => {
  const { mediafileId, projectId, audioUrl, reporter, cancelled } = props;
  const failed = { ok: false, path: audioUrl || '' };
  if (!mediafileId || !projectId || !audioUrl) return failed;
  if (cancelled?.()) return failed;

  let blob: Blob | undefined;
  try {
    blob = await loadBlobAsync(audioUrl);
  } catch (err) {
    logError(
      Severity.error,
      reporter,
      `Cloud media download failed for ${mediafileId}: ${String(err)}`
    );
    return failed;
  }
  if (!blob || cancelled?.()) return failed;

  try {
    await putCloudBackedLocalMediaBlobIfAbsent({
      mediafileId,
      projectId,
      blob,
    });
  } catch (err) {
    logError(
      Severity.error,
      reporter,
      `Local Media Blob write failed for ${mediafileId}: ${String(err)}`
    );
    return failed;
  }
  return { ok: true, path: localMediaPath(mediafileId) };
};
