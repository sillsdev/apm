/** Web Local Media Blobs, in a database apart from Orbit's (ADR 0016/0017).
 * Writes resolve on `complete`. Creating or ending Upload Pending is `strict`
 * (it may be the only copy; no double upload); the rest is `relaxed`. */

import bugsnagClient from '../auth/bugsnagClient';
import { idbStore, requestResult } from './idbStore';
import { logError, Severity } from './logErrorService';

export const LOCAL_MEDIA_DB_NAME = 'localMedia';
const DB_VERSION = 1;
const STORE = 'blobs';
const BY_STATUS = 'status';
const BY_PROJECT = 'projectId';
const BY_PROJECT_STATUS = 'projectId_status';
const BY_CLIENT_TEMP_ID = 'clientTempId';

export type LocalMediaStatus = 'uploadPending' | 'cloudBacked';

const STATUSES: readonly LocalMediaStatus[] = ['uploadPending', 'cloudBacked'];

export interface LocalMediaBlobRecord {
  /** Primary key: mediafile id once known, else clientTempId. */
  key: string;
  /** Kept after re-key so callers holding the temp id still find the blob. */
  clientTempId?: string;
  mediafileId?: string;
  /** Scopes eviction to one project (ADR 0017). */
  projectId: string;
  status: LocalMediaStatus;
  blob: Blob;
  contentType: string;
  size: number;
  createdAt: number;
  retryCount: number;
  lastAccessedAt?: number;
  /** What the upload path needs to send this blob. Opaque here: kept across
   * re-puts, validated by its owner (`store/upload/uploadPendingBlobs.ts`). */
  uploadRequest?: unknown;
}

export type PutLocalMediaBlobInput = Pick<
  LocalMediaBlobRecord,
  'projectId' | 'status' | 'blob'
> &
  Partial<
    Pick<
      LocalMediaBlobRecord,
      | 'clientTempId'
      | 'mediafileId'
      | 'contentType'
      | 'createdAt'
      | 'uploadRequest'
    >
  >;

const isLocalMediaStatus = (value: unknown): value is LocalMediaStatus =>
  // Safe: STATUSES is the closed LocalMediaStatus union; includes narrows membership.
  STATUSES.includes(value as LocalMediaStatus);

const isOptionalString = (value: unknown) =>
  value === undefined || typeof value === 'string';

/** Validates a row read from IndexedDB before code trusts its shape. */
export const isLocalMediaBlobRecord = (
  value: unknown
): value is LocalMediaBlobRecord => {
  if (typeof value !== 'object' || value === null) return false;
  // Safe: null-checked object; field types are validated on the lines below.
  const r = value as Record<string, unknown>;
  return (
    typeof r.key === 'string' &&
    r.key.length > 0 &&
    typeof r.projectId === 'string' &&
    isLocalMediaStatus(r.status) &&
    r.blob instanceof Blob &&
    typeof r.contentType === 'string' &&
    typeof r.size === 'number' &&
    typeof r.createdAt === 'number' &&
    typeof r.retryCount === 'number' &&
    isOptionalString(r.clientTempId) &&
    isOptionalString(r.mediafileId) &&
    (r.lastAccessedAt === undefined || typeof r.lastAccessedAt === 'number')
  );
};

/** A malformed row is reported, not dropped silently: it may be the only
 * copy of an Upload Pending recording. `undefined` (not found) is normal. */
const checkedRow = (value: unknown): LocalMediaBlobRecord | undefined => {
  if (value === undefined) return undefined;
  if (isLocalMediaBlobRecord(value)) return value;
  const key =
    typeof value === 'object' && value !== null && 'key' in value
      ? String(value.key)
      : 'unknown';
  logError(
    Severity.error,
    bugsnagClient,
    `${LOCAL_MEDIA_DB_NAME}: ignored malformed Local Media Blob row (key ${key})`
  );
  return undefined;
};

const toRecords = (rows: unknown[]): LocalMediaBlobRecord[] =>
  rows
    .map(checkedRow)
    .filter((row): row is LocalMediaBlobRecord => row !== undefined);

/** Strict when the write creates or ends Upload Pending (ADR 0016). */
const durabilityFor = (
  nextStatus: LocalMediaStatus,
  previousStatus?: LocalMediaStatus
): IDBTransactionDurability =>
  nextStatus === 'uploadPending' || previousStatus === 'uploadPending'
    ? 'strict'
    : 'relaxed';

const db = idbStore(LOCAL_MEDIA_DB_NAME, DB_VERSION, (database) => {
  const store = database.createObjectStore(STORE, { keyPath: 'key' });
  store.createIndex(BY_STATUS, 'status');
  store.createIndex(BY_PROJECT, 'projectId');
  store.createIndex(BY_PROJECT_STATUS, ['projectId', 'status']);
  store.createIndex(BY_CLIENT_TEMP_ID, 'clientTempId');
});

/** Closes the cached connection (tests, and before deleting the database). */
export const closeLocalMediaDb = db.close;

/** One transaction on the blobs store, resolved after it commits. */
const inTransaction = <T>(
  mode: IDBTransactionMode,
  durability: IDBTransactionDurability,
  work: (store: IDBObjectStore) => Promise<T>
): Promise<T> => db.transaction(STORE, mode, work, durability);

const findInStore = async (
  store: IDBObjectStore,
  id: string
): Promise<LocalMediaBlobRecord | undefined> => {
  const byKey = checkedRow(await requestResult(store.get(id)));
  if (byKey) return byKey;
  return checkedRow(
    await requestResult(store.index(BY_CLIENT_TEMP_ID).get(id))
  );
};

/** Removes `existing` first when the key changed (clientTempId to mediafile
 * id). In the caller's transaction, so delete and put commit together. */
const replaceRecord = async (
  store: IDBObjectStore,
  existing: LocalMediaBlobRecord | undefined,
  next: LocalMediaBlobRecord
): Promise<void> => {
  if (existing && existing.key !== next.key)
    await requestResult(store.delete(existing.key));
  await requestResult(store.put(next));
};

/** A cloud-assigned mediafile id is permanent: a later write may confirm it
 * but never change or clear it. Throws when `incoming` contradicts `known`. */
export const settledMediafileId = (
  known: string | undefined,
  incoming: string | undefined
): string | undefined => {
  if (known && incoming && known !== incoming)
    throw new Error(
      `Local Media Blob already has mediafile id ${known}; refusing ${incoming}`
    );
  return known || incoming || undefined;
};

/** Keyed by the mediafile id when known (given or stored), else
 * `clientTempId`. A re-put keeps `createdAt`, retry count and mediafile id.
 * Resolves after commit with the saved record. */
export const putLocalMediaBlob = async (
  input: PutLocalMediaBlobInput
): Promise<LocalMediaBlobRecord> => {
  if (!input.mediafileId && !input.clientTempId)
    throw new Error('putLocalMediaBlob needs mediafileId or clientTempId');
  // Peek so ending Upload Pending (status → cloudBacked) still gets strict.
  const peek = await inTransaction('readonly', 'default', async (store) => {
    const byMedia = input.mediafileId
      ? await findInStore(store, input.mediafileId)
      : undefined;
    if (byMedia) return byMedia;
    return input.clientTempId
      ? findInStore(store, input.clientTempId)
      : undefined;
  });
  return inTransaction(
    'readwrite',
    durabilityFor(input.status, peek?.status),
    async (store) => {
      // The row may be under either id: still under its clientTempId when
      // the mediafile id arrives with this put, or already re-keyed when this
      // put carries only the clientTempId.
      const existing =
        (input.mediafileId
          ? await findInStore(store, input.mediafileId)
          : undefined) ??
        (input.clientTempId
          ? await findInStore(store, input.clientTempId)
          : undefined);
      const mediafileId = settledMediafileId(
        existing?.mediafileId,
        input.mediafileId
      );
      const key = mediafileId || input.clientTempId;
      // Unreachable after the guard above; narrows `key` for the compiler.
      if (!key) throw new Error('putLocalMediaBlob lost its key');
      const record: LocalMediaBlobRecord = {
        key,
        clientTempId: input.clientTempId ?? existing?.clientTempId,
        mediafileId,
        projectId: input.projectId,
        status: input.status,
        blob: input.blob,
        contentType: input.contentType ?? input.blob.type,
        size: input.blob.size,
        createdAt: existing?.createdAt ?? input.createdAt ?? Date.now(),
        retryCount: existing?.retryCount ?? 0,
        lastAccessedAt: existing?.lastAccessedAt,
        uploadRequest: input.uploadRequest ?? existing?.uploadRequest,
      };
      await replaceRecord(store, existing, record);
      return record;
    }
  );
};

/** Check and write share one transaction, so a recording saved meanwhile is
 * never replaced by the cloud copy. One still under its clientTempId is
 * re-keyed over this row on confirm, so its own bytes win. */
export const putCloudBackedLocalMediaBlobIfAbsent = async (input: {
  mediafileId: string;
  projectId: string;
  blob: Blob;
}): Promise<LocalMediaBlobRecord> =>
  inTransaction('readwrite', 'relaxed', async (store) => {
    const existing = await findInStore(store, input.mediafileId);
    if (existing) return existing;
    const record: LocalMediaBlobRecord = {
      key: input.mediafileId,
      mediafileId: input.mediafileId,
      projectId: input.projectId,
      status: 'cloudBacked',
      blob: input.blob,
      contentType: input.blob.type,
      size: input.blob.size,
      createdAt: Date.now(),
      retryCount: 0,
    };
    await requestResult(store.put(record));
    return record;
  });

/** Finds a blob by mediafile id or the clientTempId it was saved under.
 * Given several ids (one media's aliases), returns the first match. */
export const getLocalMediaBlob = async (
  ...ids: string[]
): Promise<LocalMediaBlobRecord | undefined> =>
  inTransaction('readonly', 'default', async (store) => {
    for (const id of ids) {
      const found = await findInStore(store, id);
      if (found) return found;
    }
    return undefined;
  });

export const listLocalMediaBlobsByStatus = async (
  status: LocalMediaStatus
): Promise<LocalMediaBlobRecord[]> =>
  inTransaction('readonly', 'default', async (store) =>
    toRecords(await requestResult(store.index(BY_STATUS).getAll(status)))
  );

export const listLocalMediaBlobsByProject = async (
  projectId: string,
  status?: LocalMediaStatus
): Promise<LocalMediaBlobRecord[]> =>
  inTransaction('readonly', 'default', async (store) =>
    toRecords(
      await requestResult(
        status
          ? store.index(BY_PROJECT_STATUS).getAll([projectId, status])
          : store.index(BY_PROJECT).getAll(projectId)
      )
    )
  );

const updateRecord = async (
  id: string,
  durability: IDBTransactionDurability,
  change: (record: LocalMediaBlobRecord) => LocalMediaBlobRecord
): Promise<LocalMediaBlobRecord | undefined> =>
  inTransaction('readwrite', durability, async (store) => {
    const existing = await findInStore(store, id);
    if (!existing) return undefined;
    const next = change(existing);
    await replaceRecord(store, existing, next);
    return next;
  });

/** Cloud confirmed: keep the bytes (ADR 0016). `mediafileId` re-keys a blob
 * saved under its clientTempId; rejects if it has a different mediafile id.
 * Resolves undefined when no blob matches `id`. */
export const markLocalMediaBlobCloudBacked = async (
  id: string,
  mediafileId?: string
): Promise<LocalMediaBlobRecord | undefined> =>
  // Strict although the result is Cloud-backed: this write ends Upload
  // Pending, and losing it would cause a duplicate upload (see header).
  updateRecord(id, 'strict', (record) => {
    const settled = settledMediafileId(record.mediafileId, mediafileId);
    return {
      ...record,
      key: settled || record.key,
      mediafileId: settled,
      status: 'cloudBacked',
    };
  });

/** Counts a failed upload attempt; the blob stays Upload Pending. */
export const incrementLocalMediaBlobRetry = async (
  id: string
): Promise<LocalMediaBlobRecord | undefined> =>
  updateRecord(id, 'relaxed', (record) => ({
    ...record,
    retryCount: record.retryCount + 1,
  }));

/** Rewrites the opaque `uploadRequest` (its owner validates it when read
 * back). Resolves undefined when no blob matches `id`. */
export const updateLocalMediaBlobUploadRequest = async (
  id: string,
  change: (uploadRequest: unknown) => unknown
): Promise<LocalMediaBlobRecord | undefined> =>
  updateRecord(id, 'relaxed', (record) => ({
    ...record,
    uploadRequest: change(record.uploadRequest),
  }));

/** Records playback/use so later eviction can prefer least-recently-used. */
export const touchLocalMediaBlob = async (
  id: string,
  now: number = Date.now()
): Promise<LocalMediaBlobRecord | undefined> =>
  updateRecord(id, 'relaxed', (record) => ({ ...record, lastAccessedAt: now }));

/** Only for hard-delete, eviction, or a user-confirmed discard (ADR
 * 0016/0017), never as the normal step after a successful upload. */
export const deleteLocalMediaBlob = async (id: string): Promise<boolean> =>
  // Strict for every delete: only discarding an Upload Pending blob strictly
  // needs it, but a user-confirmed discard must not reappear after power loss
  // and deletes are rare enough that the flush cost doesn't matter.
  inTransaction('readwrite', 'strict', async (store) => {
    const existing = await findInStore(store, id);
    if (!existing) return false;
    await requestResult(store.delete(existing.key));
    return true;
  });

/** Read, `test` and delete share one transaction, so another tab's write
 * (an upload settling it) can't slip between: a caller never deletes a blob
 * in a state it did not check. Same rules as deleteLocalMediaBlob. */
export const deleteLocalMediaBlobIf = async (
  id: string,
  test: (record: LocalMediaBlobRecord) => boolean
): Promise<LocalMediaBlobRecord | undefined> =>
  inTransaction('readwrite', 'strict', async (store) => {
    const existing = await findInStore(store, id);
    if (!existing || !test(existing)) return undefined;
    await requestResult(store.delete(existing.key));
    return existing;
  });
