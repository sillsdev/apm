import type { ISharedStrings } from '../model';

/** Error useFetchMediaUrl reports when the local copy is missing. */
export const NoOfflineFile = 'no offline file';

/** User-facing text for a useFetchMediaUrl error. */
export const mediaErrorMessage = (
  error: string | null | undefined,
  ts: Pick<ISharedStrings, 'fileNotFound' | 'mediaError'>
) => {
  if (!error) return ts.mediaError;
  return error.startsWith(NoOfflineFile) ? ts.fileNotFound : error;
};
