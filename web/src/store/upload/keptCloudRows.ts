/**
 * Cloud rows a failed PUT kept (TT-7907). When the POST carried an
 * offline-id, the failed-upload cleanup keeps the server mediafile so the
 * retry PUTs to that same row instead of making a new one. If the user then
 * drops the take (Pending Uploads Dismiss on desktop, confirmed discard on
 * web), that row has no audio and nothing will fill it, so it is deleted.
 *
 * A delete is queued here first and then sent (`flushKeptRowDeletes`), so
 * one that can't reach the server (offline, expired sign-in) is kept and sent
 * again the next time the queue is flushed: another Dismiss or discard, or
 * the next successful upload. localStorage holds the queue on both platforms;
 * it is a short list of ids. This module has no other dependencies, so the
 * pending-upload stores can use it without pulling in the API client.
 */
const STORAGE_KEY = 'keptCloudRowDeletesV1';

/** True for a server mediafile id (a positive integer as a string). */
export const isServerMediafileId = (value: unknown): value is string =>
  typeof value === 'string' && /^\d+$/.test(value);

/** Kept-row deletes not yet confirmed by the server. */
export const pendingKeptRowDeletes = (): string[] => {
  try {
    const parsed = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? '[]'
    ) as unknown;
    return Array.isArray(parsed) ? parsed.filter(isServerMediafileId) : [];
  } catch {
    // Unreadable storage holds nothing we can act on.
    return [];
  }
};

/** Replaces the queue. */
export const saveKeptRowDeletes = (ids: string[]): void => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Quota / private mode, as in pendingMediaUploads: the take is already
    // dropped; at worst its empty row stays on the server.
  }
};

/** Queues the delete of kept cloud row `mediafileId`. */
export const queueKeptRowDelete = (mediafileId: string): void => {
  if (!isServerMediafileId(mediafileId)) return;
  const ids = pendingKeptRowDeletes();
  if (!ids.includes(mediafileId)) saveKeptRowDeletes([...ids, mediafileId]);
};
