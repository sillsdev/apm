import { getLocalMediaBlob } from './localMediaBlobStore';
import { logError, Severity, type ErrorReporter } from './logErrorService';

/** Web: missing when no blob is stored under any of `ids` (ADR 0017). A
 * failed IndexedDB read counts as missing, so the caller re-downloads; it is
 * logged as info because that fallback recovers. */
export const isLocalMediaMissing = async (
  ids: readonly string[],
  reporter: ErrorReporter
): Promise<boolean> => {
  if (ids.length === 0) return true;
  try {
    const record = await getLocalMediaBlob(...ids);
    return !record?.blob;
  } catch (err) {
    logError(
      Severity.info,
      reporter,
      `Local Media Blob read failed for ${ids.join(', ')}; treating as missing: ${String(err)}`
    );
    return true;
  }
};
