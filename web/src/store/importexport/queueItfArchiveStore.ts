/**
 * The last queue-built catch-up ITF (TT-7913), kept so a retry, even after a
 * restart, sends the very same file while the backlog is unchanged. Rebuilding
 * gives new bytes (the archive is dated) and a new name, and the multipart
 * upload (TT-7910) only resumes a file with the same name, size and parts.
 *
 * One row. Its own database, apart from Orbit's, the Local Media Blob store
 * and the multipart progress, so no schema can disturb another. Losing the row
 * only costs re-uploading the ITF from the start.
 */

import { idbStore, requestResult } from '../../utils/idbStore';

export const ITF_ARCHIVE_DB_NAME = 'itfQueueArchive';
const STORE = 'archive';
const ROW_KEY = 'catch-up';
const DB_VERSION = 1;

export interface QueueItfArchive {
  /** What the archive holds (see buildQueueItf); another backlog misses. */
  fingerprint: string;
  fileName: string;
  buffer: Uint8Array;
}

const isQueueItfArchive = (value: unknown): value is QueueItfArchive => {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.fingerprint === 'string' &&
    typeof v.fileName === 'string' &&
    v.fileName !== '' &&
    v.buffer instanceof Uint8Array
  );
};

const db = idbStore(ITF_ARCHIVE_DB_NAME, DB_VERSION, (database) => {
  database.createObjectStore(STORE);
});

/** Closes the cached connection (tests, and before deleting the database). */
export const closeQueueItfArchiveDb = db.close;

const run = <T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> => db.transaction(STORE, mode, (s) => requestResult(work(s)));

/** The kept archive when it holds `fingerprint`'s backlog, else undefined. */
export const loadQueueItfArchive = async (
  fingerprint: string
): Promise<QueueItfArchive | undefined> => {
  const row: unknown = await run('readonly', (s) => s.get(ROW_KEY));
  return isQueueItfArchive(row) && row.fingerprint === fingerprint
    ? row
    : undefined;
};

/** Keeps `archive`, replacing any earlier one. */
export const saveQueueItfArchive = (archive: QueueItfArchive): Promise<void> =>
  run('readwrite', (s) => s.put(archive, ROW_KEY)).then(() => undefined);

/** Drops the kept archive (its backlog was imported, or is gone). */
export const forgetQueueItfArchive = (): Promise<void> =>
  run('readwrite', (s) => s.delete(ROW_KEY)).then(() => undefined);
