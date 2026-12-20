/** TT-7907: a row kept for a retry's PUT is deleted if the take is dropped;
 * deletes queue in localStorage until a flush reaches the server. No deps, so
 * pending-upload stores can use it without pulling in the API client. */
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
