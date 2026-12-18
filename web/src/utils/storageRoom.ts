import { logError, Severity, type ErrorReporter } from './logErrorService';

/** True when the browser can't tell (no `navigator.storage.estimate`, or it
 *  fails), so a missing API never blocks a download; IndexedDB write failures
 *  are still reported per file. */
export const hasStorageRoomFor = async (
  bytes: number,
  reporter: ErrorReporter
): Promise<boolean> => {
  if (bytes <= 0) return true;
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate)
    return true;
  try {
    const { quota, usage } = await navigator.storage.estimate();
    if (quota === undefined || usage === undefined) return true;
    return quota - usage >= bytes;
  } catch (err) {
    logError(
      Severity.info,
      reporter,
      `Storage estimate failed; downloading anyway: ${String(err)}`
    );
    return true;
  }
};
