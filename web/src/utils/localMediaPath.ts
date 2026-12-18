/** Prefix `fetchUrl` gives a Local Media Blob path on web (ADR 0017); a string
 * since `fetchUrl` also returns desktop file paths and cloud urls. */
const LOCAL_MEDIA_PATH_PREFIX = 'local-media:';

export const localMediaPath = (mediafileId: string): string =>
  `${LOCAL_MEDIA_PATH_PREFIX}${mediafileId}`;

export const isLocalMediaPath = (path: string | undefined | null): boolean =>
  typeof path === 'string' && path.startsWith(LOCAL_MEDIA_PATH_PREFIX);

/** The mediafile id (or Upload Pending key) a `local-media:` path names. */
export const localMediaIdFromPath = (
  path: string | undefined | null
): string | undefined =>
  isLocalMediaPath(path)
    ? path?.slice(LOCAL_MEDIA_PATH_PREFIX.length) || undefined
    : undefined;
