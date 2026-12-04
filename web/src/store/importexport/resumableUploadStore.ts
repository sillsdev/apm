/**
 * Saved progress of resumable ITF multipart uploads (TT-7910), so a dropped
 * connection resumes from the last finished part instead of from zero.
 *
 * Its own database, apart from Orbit's and the Local Media Blob store, so
 * neither schema can disturb the other. Rows are small bookkeeping: losing
 * one only costs re-uploading parts, so writes use `relaxed` durability.
 */
import { logError, Severity } from '../../utils/logErrorService';

/** The global errorReporter (Bugsnag client) or a string tag. */
export type ErrorReporter = Parameters<typeof logError>[1];

export const ITF_UPLOAD_DB_NAME = 'itfUpload';
export const ITF_UPLOAD_STORE = 'uploads';
const DB_VERSION = 1;

export interface SavedPart {
  partNumber: number;
  etag: string;
  /** SHA-256 of the part's bytes, so a rebuilt file can't reuse a stale part. */
  sha256: string;
}

export interface ResumableUploadState {
  /** Resume key: which local ITF this upload is for (see `resumeKey`). */
  key: string;
  uploadId: string;
  /** Full S3 key, for complete and abort. */
  s3Key: string;
  /** Server-side file name, for part URLs and the import request. */
  filename: string;
  size: number;
  partSize: number;
  /** When the multipart upload was initiated (ms since epoch). */
  createdAt: number;
  parts: SavedPart[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0;

const isPositiveInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0;

const isSavedPart = (value: unknown): value is SavedPart =>
  isRecord(value) &&
  isPositiveInt(value.partNumber) &&
  isNonEmptyString(value.etag) &&
  isNonEmptyString(value.sha256);

/** Validates a row read from IndexedDB before code trusts its shape. */
export const isResumableUploadState = (
  value: unknown
): value is ResumableUploadState =>
  isRecord(value) &&
  isNonEmptyString(value.key) &&
  isNonEmptyString(value.uploadId) &&
  isNonEmptyString(value.s3Key) &&
  isNonEmptyString(value.filename) &&
  isPositiveInt(value.size) &&
  isPositiveInt(value.partSize) &&
  typeof value.createdAt === 'number' &&
  Number.isFinite(value.createdAt) &&
  Array.isArray(value.parts) &&
  value.parts.every(isSavedPart);

let dbPromise: Promise<IDBDatabase> | undefined;

const openDb = (): Promise<IDBDatabase> => {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(ITF_UPLOAD_DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(ITF_UPLOAD_STORE, { keyPath: 'key' });
      };
      request.onsuccess = () => {
        const db = request.result;
        // Another tab upgrading the schema needs this connection closed.
        db.onversionchange = () => {
          db.close();
          dbPromise = undefined;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () =>
        reject(new Error(`${ITF_UPLOAD_DB_NAME} open blocked`));
    });
    // A failed open must not poison every later call.
    dbPromise.catch(() => {
      dbPromise = undefined;
    });
  }
  return dbPromise;
};

/** Closes the cached connection (tests, and before deleting the database). */
export const closeUploadStateDb = async (): Promise<void> => {
  const pending = dbPromise;
  dbPromise = undefined;
  if (!pending) return;
  try {
    (await pending).close();
  } catch {
    // Open already failed; there is no connection to close.
  }
};

/** Resolves once the transaction commits, not when its request succeeds. */
const committed = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'));
  });

/**
 * Returns every well-formed saved upload. A malformed row cannot be resumed
 * or aborted (its upload id is not trustworthy), so it is deleted in the same
 * transaction and reported; the upload then starts from the first part.
 */
export const loadUploadStates = async (
  errorReporter: ErrorReporter
): Promise<ResumableUploadState[]> => {
  const db = await openDb();
  const tx = db.transaction(ITF_UPLOAD_STORE, 'readwrite', {
    durability: 'relaxed',
  });
  const done = committed(tx);
  const states: ResumableUploadState[] = [];
  const dropped: string[] = [];
  const request = tx.objectStore(ITF_UPLOAD_STORE).openCursor();
  request.onsuccess = () => {
    const cursor = request.result;
    if (!cursor) return;
    if (isResumableUploadState(cursor.value)) states.push(cursor.value);
    else {
      dropped.push(String(cursor.primaryKey));
      cursor.delete();
    }
    cursor.continue();
  };
  await done;
  for (const key of dropped) {
    logError(
      Severity.info,
      errorReporter,
      `${ITF_UPLOAD_DB_NAME}: dropped malformed saved upload (key ${key})`
    );
  }
  return states;
};

const write = async (
  work: (store: IDBObjectStore) => IDBRequest
): Promise<void> => {
  const db = await openDb();
  const tx = db.transaction(ITF_UPLOAD_STORE, 'readwrite', {
    durability: 'relaxed',
  });
  const done = committed(tx);
  work(tx.objectStore(ITF_UPLOAD_STORE));
  await done;
};

export const putUploadState = (state: ResumableUploadState): Promise<void> =>
  write((store) => store.put(state));

export const deleteUploadState = (key: string): Promise<void> =>
  write((store) => store.delete(key));
