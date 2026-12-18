/** Web Upload Pending queue: Local Media Blobs are its source of truth (ADR
 * 0016), saved before the cloud attempt and kept Cloud-backed after. Desktop
 * uses `pendingMediaUploads.ts`. */

import type { RecordOperation } from '@orbit/records';
import bugsnagClient from '../../auth/bugsnagClient';
import { UploadType } from '../../components/UploadType';
import {
  deleteLocalMediaBlob,
  deleteLocalMediaBlobIf,
  getLocalMediaBlob,
  incrementLocalMediaBlobRetry,
  listLocalMediaBlobsByProject,
  listLocalMediaBlobsByStatus,
  markLocalMediaBlobCloudBacked,
  putLocalMediaBlob,
  updateLocalMediaBlobUploadRequest,
  type LocalMediaBlobRecord,
} from '../../utils/localMediaBlobStore';
import { isServerMediafileId, queueKeptRowDelete } from './keptCloudRows';
import { isUploadPendingInFlight } from './uploadPendingClaims';
import { logError, Severity } from '../../utils/logErrorService';
import {
  pendingUploadIdentityKey,
  pendingUploadPassageKey,
  randomId,
  type PendingUploadIdentity,
  type PendingUploadMediaRecord,
  type PendingUploadRestore,
} from './pendingMediaUploads';

export {
  claimUploadPending,
  isUploadPendingInFlight,
  joinUploadPending,
  releaseUploadPending,
  whenUploadPendingIdle,
} from './uploadPendingClaims';

/** Same-tab notify for the Team badge. IndexedDB has no `storage` event, and
 * Node tests have no `window`, so listeners live in-process. */
const uploadPendingListeners = new Set<() => void>();

const notifyUploadPendingChanged = (): void => {
  for (const listener of uploadPendingListeners) listener();
};

/** Subscribe to Upload Pending list changes. Returns unsubscribe. */
export const subscribeUploadPendingBlobs = (
  onChange: () => void
): (() => void) => {
  uploadPendingListeners.add(onChange);
  return () => {
    uploadPendingListeners.delete(onChange);
  };
};

/** What a web Upload Pending blob needs to be sent to the cloud again. */
export interface UploadPendingRequest {
  uploadType: UploadType;
  record: PendingUploadMediaRecord;
  restore?: PendingUploadRestore;
  /** Server mediafile a failed PUT left without audio (TT-7907). Kept so the
   * drain PUTs to it; deleted if the user discards the take. */
  keptMediafileId?: string;
  /** Server mediafile this take's audio PUT reached (TT-7904), as desktop's
   * `audioSentTo`: a later POST getting that row back skips the PUT. */
  audioSentTo?: string;
  /** HTTP status of the refusal that parked this take (TT-7904, see
   * UploadPendingResult). Drains skip it; a new attempt clears it. */
  parkedStatus?: number;
  /** Changes to, or links to, this take while local-only (splitLocalOnlyOps).
   * Replayed once the take is on the server. */
  held?: RecordOperation[];
}

export interface UploadPendingEntry {
  /** Local Media Blob key; the clientTempId while Upload Pending. */
  key: string;
  projectId: string;
  file: File;
  retryCount: number;
  request: UploadPendingRequest;
}

const UPLOAD_TYPES = new Set<unknown>(Object.values(UploadType));

/** Validates `uploadRequest` read back from IndexedDB before it is trusted. */
export const isUploadPendingRequest = (
  value: unknown
): value is UploadPendingRequest => {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  if (!UPLOAD_TYPES.has(v.uploadType)) return false;
  if (typeof v.record !== 'object' || v.record === null) return false;
  const record = v.record as Record<string, unknown>;
  // useMediaUpload sends the remote plan id as a number (remoteIdNum) once the
  // plan has one, and the local UUID string before that.
  const planIdOk =
    (typeof record.planId === 'string' && record.planId !== '') ||
    (typeof record.planId === 'number' && Number.isFinite(record.planId));
  if (
    !planIdOk ||
    typeof record.originalFile !== 'string' ||
    typeof record.contentType !== 'string'
  )
    return false;
  if (v.restore === undefined) return true;
  return (
    typeof v.restore === 'object' &&
    v.restore !== null &&
    typeof (v.restore as Record<string, unknown>).kind === 'string'
  );
};

/** The take's name now, as Save's rename of an autosave is held (see
 * splitLocalOnlyOps). Read from `held`, not written to the request: a running
 * attempt re-saves the blob from the request it started with. */
const currentFileName = (
  key: string,
  { record, held }: UploadPendingRequest
): string => {
  let name = record.originalFile;
  for (const op of Array.isArray(held) ? held : []) {
    if (
      op.op === 'replaceAttribute' &&
      op.record.type === 'mediafile' &&
      op.record.id === key &&
      op.attribute === 'originalFile' &&
      typeof op.value === 'string'
    )
      name = op.value;
  }
  return name;
};

const toEntry = (row: LocalMediaBlobRecord): UploadPendingEntry | undefined => {
  if (!isUploadPendingRequest(row.uploadRequest)) {
    // Kept in the store (it may be the only copy of the audio) but it cannot
    // be retried automatically, so make its existence visible.
    logError(
      Severity.error,
      bugsnagClient,
      `uploadPending blob ${row.key} has no valid upload request; not retried`
    );
    return undefined;
  }
  const {
    record: recorded,
    keptMediafileId,
    audioSentTo,
    parkedStatus,
    ...rest
  } = row.uploadRequest;
  const record = {
    ...recorded,
    originalFile: currentFileName(row.key, row.uploadRequest),
  };
  // A kept id that isn't a server id can't be acted on; drop it, keep the take.
  const request: UploadPendingRequest = {
    record,
    ...rest,
    ...(isServerMediafileId(keptMediafileId) ? { keptMediafileId } : {}),
    ...(isServerMediafileId(audioSentTo) ? { audioSentTo } : {}),
    ...(Number.isInteger(parkedStatus) ? { parkedStatus } : {}),
  };
  return {
    key: row.key,
    projectId: row.projectId,
    file: new File([row.blob], record.originalFile, {
      type: row.contentType || record.contentType,
    }),
    retryCount: row.retryCount,
    request,
  };
};

/** A project's entries for the drain and leave gate, oldest first. Skips
 * project resources an older build saved: re-uploading one leaves an orphan
 * mediafile. The Pending Uploads dialog still lists them for discard. */
export const listUploadPendingEntries = async (
  projectId: string
): Promise<UploadPendingEntry[]> =>
  (await listLocalMediaBlobsByProject(projectId, 'uploadPending'))
    .sort((a, b) => a.createdAt - b.createdAt)
    .map(toEntry)
    .filter(
      (e): e is UploadPendingEntry =>
        e !== undefined && e.request.uploadType !== UploadType.ProjectResource
    );

/** Upload Pending entries in `projectIds`, oldest first (Team badge/dialog).
 * Callers pass the user's projects so another user's takes on a shared
 * device are neither shown nor uploaded with this user's token. */
export const listUploadPendingEntriesForProjects = async (
  projectIds: ReadonlySet<string>
): Promise<UploadPendingEntry[]> =>
  (await listLocalMediaBlobsByStatus('uploadPending'))
    .filter((row) => projectIds.has(row.projectId))
    .sort((a, b) => a.createdAt - b.createdAt)
    .map(toEntry)
    .filter((e): e is UploadPendingEntry => e !== undefined);

/** Count of Upload Pending Local Media Blobs in any of `projectIds`. */
export const uploadPendingBlobCountForProjects = async (
  projectIds: ReadonlySet<string>
): Promise<number> =>
  (await listLocalMediaBlobsByStatus('uploadPending')).filter((row) =>
    projectIds.has(row.projectId)
  ).length;

/** Key a retried Save reuses (TT-7365); needs a passage, see
 * `findPendingUploadIdForIdentity`. TT-7904: names repeat per passage, so
 * size must match too, as desktop `pendingUploadOfflineFields` does. */
export const findUploadPendingKeyForIdentity = async (
  projectId: string,
  identity: PendingUploadIdentity,
  fileSize: number
): Promise<string | undefined> => {
  if (!identity.passageId) return undefined;
  const key = pendingUploadIdentityKey(identity);
  return (await listUploadPendingEntries(projectId)).find(
    (e) =>
      pendingUploadIdentityKey(e.request.record) === key &&
      e.file.size === fileSize
  )?.key;
};

/** True when this passage has an Upload Pending recording (TT-7366 warn). */
export const hasUploadPendingForPassage = async (
  projectId: string,
  query: { planId: string; passageId: string; artifactTypeId?: string | null }
): Promise<boolean> => {
  if (!query.passageId) return false;
  const key = pendingUploadPassageKey(query);
  return (await listUploadPendingEntries(projectId)).some(
    (e) => pendingUploadPassageKey(e.request.record) === key
  );
};

/** Drops this passage's Upload Pending blobs, except in-flight and `keep` ones
 * (a just-saved file is the only copy of its audio); `filter` as desktop
 * `clearPendingUploads`. Queues kept-row deletes, as discard does (TT-7907) */
export const clearUploadPendingForPassage = async (
  projectId: string,
  query: { planId: string; passageId: string; artifactTypeId?: string | null },
  filter?: (record: PendingUploadMediaRecord) => boolean,
  { keep = [] }: { keep?: readonly string[] } = {}
): Promise<void> => {
  if (!query.passageId) return;
  const key = pendingUploadPassageKey(query);
  const toClear = (await listUploadPendingEntries(projectId)).filter(
    (e) =>
      pendingUploadPassageKey(e.request.record) === key &&
      !isUploadPendingInFlight(e.key) &&
      !keep.includes(e.key) &&
      (!filter || filter(e.request.record))
  );
  for (const e of toClear) {
    // TT-7904: the list may be stale by now. An upload in this tab may have
    // started, and one in another tab may have finished (the blob is then
    // Cloud-backed, or its kept row has audio): read the blob again.
    if (isUploadPendingInFlight(e.key)) continue;
    const dropped = await dropUploadPendingBlob(e.key);
    if (dropped?.keptRow) queueKeptRowDelete(dropped.keptRow);
  }
  if (toClear.length > 0) notifyUploadPendingChanged();
};

/** Deletes the blob only while still Upload Pending, returning its kept row
 * as at the delete (TT-7907), so a take another tab just finished keeps both.
 * Undefined when nothing was deleted. */
const dropUploadPendingBlob = async (
  key: string
): Promise<{ keptRow?: string } | undefined> => {
  const row = await deleteLocalMediaBlobIf(
    key,
    (r) => r.status === 'uploadPending'
  );
  if (!row) return undefined;
  const keptRow = (row.uploadRequest as { keptMediafileId?: unknown })
    ?.keptMediafileId;
  return isServerMediafileId(keptRow) ? { keptRow } : {};
};

/** Discards one Upload Pending blob, only after a user-confirmed data-loss
 * warning (ADR 0017 / step 05). False once the take reached the cloud. */
export const discardUploadPendingBlob = async (
  key: string
): Promise<boolean> => {
  if (!key) return false;
  // A take uploading now may PUT to its kept row; leave that row alone.
  const inFlight = isUploadPendingInFlight(key);
  const dropped = await dropUploadPendingBlob(key);
  if (!dropped) return false;
  if (dropped.keptRow && !inFlight) queueKeptRowDelete(dropped.keptRow);
  notifyUploadPendingChanged();
  return true;
};

/** The row a failed PUT kept for this pending take (TT-7907), deleted on
 * discard. None once Cloud-backed or while uploading (that upload may PUT to
 * it; `evenInFlight` is for its own re-save). */
const keptMediafileIdOf = async (
  key: string,
  options: { evenInFlight?: boolean } = {}
): Promise<string | undefined> => {
  if (!options.evenInFlight && isUploadPendingInFlight(key)) return undefined;
  const row = await getLocalMediaBlob(key);
  if (row?.status !== 'uploadPending') return undefined;
  return toEntry(row)?.request.keptMediafileId;
};

/** The changes held on this still-pending take (see uploadPendingHeldOps). */
const heldOpsOf = async (key: string): Promise<RecordOperation[]> => {
  const row = await getLocalMediaBlob(key);
  if (row?.status !== 'uploadPending') return [];
  const held = (row.uploadRequest as { held?: unknown } | undefined)?.held;
  return Array.isArray(held) ? (held as RecordOperation[]) : [];
};

/** Discards `projectId`'s Upload Pending blobs, only after a user-confirmed
 * data-loss warning (ADR 0017 / step 05); never used by eviction. */
export const discardUploadPendingForProject = async (
  projectId: string
): Promise<number> => {
  if (!projectId) return 0;
  const rows = await listLocalMediaBlobsByProject(projectId, 'uploadPending');
  let deleted = 0;
  for (const row of rows) {
    if (await deleteLocalMediaBlob(row.key)) deleted += 1;
  }
  if (deleted > 0) notifyUploadPendingChanged();
  return deleted;
};

export const newUploadPendingKey = (): string => randomId();

/** Saves the recording as an Upload Pending Local Media Blob. Resolves only
 * after a strict commit, so the device copy survives a crash or reload
 * before the cloud upload is tried. */
export const saveUploadPendingBlob = async (args: {
  key: string;
  projectId: string;
  file: File;
  request: UploadPendingRequest;
  /** A Retry of the stored take, so these are the bytes an earlier attempt
   * sent. False for a Save, which may carry a new recording. */
  isRetry?: boolean;
}): Promise<void> => {
  const { key, projectId, file, request, isRetry = false } = args;
  // Each attempt re-saves the blob; its POST (same key, so same offline id)
  // gets back the row an earlier failed PUT kept, so keep that on record.
  const keptMediafileId = await keptMediafileIdOf(key, { evenInFlight: true });
  // Changes held while the take was local-only (e.g. its segmentation) are
  // replayed after this upload succeeds; a re-save must not drop them.
  const held = await heldOpsOf(key);
  // The audio an earlier attempt already PUT: a Retry's POST gets that row
  // back and must not send the audio again (TT-7904). A Save sends its own
  // bytes, which may not be the ones that row has, so it never skips the PUT.
  const audioSentTo = isRetry ? await uploadPendingAudioSentTo(key) : undefined;
  await putLocalMediaBlob({
    clientTempId: key,
    projectId,
    status: 'uploadPending',
    blob: file,
    contentType: file.type || request.record.contentType,
    uploadRequest: {
      ...request,
      ...(keptMediafileId ? { keptMediafileId } : {}),
      ...(held.length > 0 ? { held } : {}),
      ...(audioSentTo ? { audioSentTo } : {}),
    },
  });
  notifyUploadPendingChanged();
};

/** A cloud attempt failed; the blob stays Upload Pending for a later retry.
 * `keptMediafileId` is the server row a failed PUT kept for it (TT-7907). */
export const recordUploadPendingFailure = async (
  key: string,
  keptMediafileId?: string
): Promise<void> => {
  await incrementLocalMediaBlobRetry(key);
  if (keptMediafileId)
    await updateLocalMediaBlobUploadRequest(key, (request) => ({
      // Safe: saveUploadPendingBlob stored an object here; toEntry
      // validates the whole request when it is read back.
      ...(request as object),
      keptMediafileId,
    }));
};

/** Notes the row the PUT reached, so a later attempt getting it back skips
 * the PUT (TT-7904); it now has audio, so it is no longer a kept row (TT-7907)
 * for a discard to delete. */
export const markUploadPendingAudioSent = async (
  key: string,
  mediafileId: string | undefined
): Promise<void> => {
  await updateLocalMediaBlobUploadRequest(key, (request) => {
    if (typeof request !== 'object' || request === null) return request;
    const { keptMediafileId: _cleared, ...rest } = request as Record<
      string,
      unknown
    >;
    return mediafileId ? { ...rest, audioSentTo: mediafileId } : rest;
  });
};

/** The server mediafile this still-pending take's audio already reached. */
export const uploadPendingAudioSentTo = async (
  key: string
): Promise<string | undefined> => {
  const row = await getLocalMediaBlob(key);
  if (row?.status !== 'uploadPending') return undefined;
  return toEntry(row)?.request.audioSentTo;
};

/** The server refused this take for good: park it so drains skip it until
 * the user retries (TT-7904). `statusNum` is shown to the user. */
export const parkUploadPending = async (
  key: string,
  statusNum: number
): Promise<void> => {
  await updateLocalMediaBlobUploadRequest(key, (request) =>
    typeof request === 'object' && request !== null
      ? { ...request, parkedStatus: statusNum }
      : request
  );
  notifyUploadPendingChanged();
};

export const isUploadPendingParked = (entry: UploadPendingEntry): boolean =>
  entry.request.parkedStatus !== undefined;

/** Marks the blob Cloud-backed (ADR 0016) and drops earlier attempts of the
 * same Save (identity and size, as findUploadPendingKeyForIdentity). A Retry
 * drops none (TT-7904). */
export const settleUploadPending = async (args: {
  key: string;
  mediafileId: string | undefined;
  projectId: string;
  identity: PendingUploadIdentity;
  /** TT-7913: blobs that are takes of their own, never earlier attempts. */
  keep?: ReadonlySet<string>;
  /** A drain or dialog Retry of this one take: other takes are left alone. */
  retry?: boolean;
}): Promise<void> => {
  const { key, mediafileId, projectId, identity, keep, retry } = args;
  const size = (await getLocalMediaBlob(key))?.size;
  await markLocalMediaBlobCloudBacked(key, mediafileId);
  if (identity.passageId && !retry && size !== undefined) {
    const identityKey = pendingUploadIdentityKey(identity);
    const superseded = (await listUploadPendingEntries(projectId)).filter(
      (e) =>
        e.key !== key &&
        !keep?.has(e.key) &&
        !isUploadPendingInFlight(e.key) &&
        e.file.size === size &&
        pendingUploadIdentityKey(e.request.record) === identityKey
    );
    for (const e of superseded) {
      if (!isUploadPendingInFlight(e.key)) await dropUploadPendingBlob(e.key);
    }
  }
  notifyUploadPendingChanged();
};

/** Scopes no passage, so settling removes no other blob. */
const NO_IDENTITY: PendingUploadIdentity = {
  planId: '',
  passageId: '',
  artifactTypeId: '',
  originalFile: '',
};

/** TT-7913 (Q9): settles takes a confirmed catch-up ITF carried. `serverIdFor`
 * gives the server id once the pull brings the row with the key as
 * `offlineId`; until then the blob keeps its key. */
export const settleUploadPendingFromItf = async (
  keys: readonly string[],
  serverIdFor: (key: string) => string | undefined
): Promise<void> => {
  // Each key is a take of its own in the ITF (its own mediafile row), so
  // settling one must not remove another as an earlier attempt.
  const keep = new Set(keys);
  for (const key of keys) {
    const row = await getLocalMediaBlob(key);
    if (row?.status !== 'uploadPending') continue;
    await settleUploadPending({
      keep,
      key,
      mediafileId: serverIdFor(key),
      projectId: row.projectId,
      identity: toEntry(row)?.request.record ?? NO_IDENTITY,
    });
  }
};
