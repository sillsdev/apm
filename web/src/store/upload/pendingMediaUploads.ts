import { RecordKeyMap } from '@orbit/records';
import { UploadType } from '../../components/UploadType';
import { remoteIdNum } from '../../crud/remoteId';
import { MediaFileAttributes } from '../../model';
import { evictMediaCache } from '../../utils/evictMediaCache';
import { isServerMediafileId, queueKeptRowDelete } from './keptCloudRows';

// Desktop pending-upload queue: localStorage rows for staged media files. Web
// keeps Upload Pending on the Local Media Blob (uploadPendingBlobs.ts,
// ADR 0016); the types and identity keys here are shared by both.
const STORAGE_KEY = 'pendingMediaUploadsV1';

/** Serializable snapshot for POST /api/mediafiles (same shape as nextUpload `record`). */
export type PendingUploadMediaRecord = MediaFileAttributes & {
  planId: string;
  passageId?: string;
  artifactTypeId?: string | null;
  userId: string;
  recordedbyUserId?: string;
  sourceMediaId?: string;
};

/**
 * Domain side-effects that normal UI `afterUploadCb` would run on success.
 * Persisted on the pending row so Home → Retry can recreate Orbit links
 * after re-upload (TT-7363).
 */
export type PendingUploadRestore =
  | {
      kind: 'intellectualproperty';
      rightsHolder: string;
      organizationId: string;
      notes?: string;
      transcription?: string;
    }
  | {
      kind: 'comment';
      discussionId: string;
      commentId?: string;
      text: string;
      /**
       * JSON string matching useSaveComment / computeCommentVisibleString.
       * Optional for older pending rows staged before TT-7363 visible fix.
       */
      visible?: string;
    }
  | {
      kind: 'title';
      sectionId: string;
    }
  | {
      kind: 'sectionresource';
      sectionId: string;
      description: string | null;
      sequenceNum: number;
      orgWorkflowStepId: string;
      passageId?: string;
      artifactCategoryId?: string;
      topic?: string;
    }
  | {
      kind: 'sourceMedia';
      sourceMediaId: string;
    }
  | {
      /**
       * Term Verify Audio Translation: recreate orgkeytermtarget after Retry
       * (TT-7721). Mirrors useKeyTermSave create path.
       */
      kind: 'orgkeytermtarget';
      term: string;
      termIndex: number;
      target: string;
      organizationId: string;
    }
  | {
      /** Replacement audio: add the mediareplacement that links it, or relink an existing one. */
      kind: 'replacement';
      passageId: string;
      /** The replacement getting this new audio. Left out when the upload adds a new replacement. */
      replacementId?: string;
      selectionStart?: number;
      selectionEnd?: number;
      title?: string;
      name?: string;
      note?: string;
      outputMediafileId?: string;
    };

export type PendingRestoreInput =
  PendingUploadRestore | (() => PendingUploadRestore | undefined);

export interface PendingUploadRecord {
  id: string;
  failedAt: string;
  localAbsolutePath: string;
  fileSize: number;
  uploadType: UploadType;
  record: PendingUploadMediaRecord;
  /** Optional secondary-link restore metadata (TT-7363). */
  restore?: PendingUploadRestore;
  /** Mediafile offline-id, so a retried POST whose response was lost gets back
   *  the row it made (TT-7909). Older rows get one on their next attempt. */
  offlineId?: string;
  /** Server mediafile id whose audio PUT finished for this take (TT-7909). */
  audioSentTo?: string;
  /** Server mediafile a failed PUT left without audio (TT-7907): the retry
   *  PUTs to it; Dismiss deletes it. */
  keptMediafileId?: string;
}

/** Identity for matching pending rows across different staged disk paths (TT-7347). */
export type PendingUploadIdentity = Pick<
  PendingUploadMediaRecord,
  'planId' | 'passageId' | 'artifactTypeId' | 'originalFile'
>;

export const randomId = (): string =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `pu-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;

export function loadPendingMediaUploads(): PendingUploadRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed as PendingUploadRecord[];
  } catch {
    return [];
  }
}

/** Fired on this window when the pending list changes (localStorage `storage`
 * events only reach *other* windows, so same-window listeners need this). */
const CHANGE_EVENT = 'pendingMediaUploadsChanged';

function savePendingMediaUploads(items: PendingUploadRecord[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore quota / private mode
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }
}

/** Subscribe to pending upload list changes. Returns an unsubscribe function. */
export function subscribePendingMediaUploads(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

export function pendingUploadIdentityKey(
  record: PendingUploadIdentity
): string {
  return [
    record.planId || '',
    record.passageId || '',
    record.artifactTypeId || '',
    record.originalFile || '',
  ].join('\0');
}

/** Passage-level match (any originalFile) for TT-7366 re-record/upload warn. */
export function pendingUploadPassageKey(
  record: Pick<
    PendingUploadMediaRecord,
    'planId' | 'passageId' | 'artifactTypeId'
  >
): string {
  return [
    record.planId || '',
    record.passageId || '',
    record.artifactTypeId || '',
  ].join('\0');
}

/** Plan and passage ids as pending upload rows store them. */
export const pendingUploadIds = (
  keyMap: RecordKeyMap,
  planId: string,
  passageId: string
) => ({
  planId: String(remoteIdNum('plan', planId, keyMap) || planId),
  passageId: String(remoteIdNum('passage', passageId, keyMap) || passageId),
});

/** True when a pending upload exists for this plan/passage/artifact (vernacular: null/''/undefined). */
export function hasPendingUploadForPassage(query: {
  planId: string;
  passageId: string;
  artifactTypeId?: string | null;
}): boolean {
  if (!query.passageId) return false;
  const key = pendingUploadPassageKey(query);
  return loadPendingMediaUploads().some(
    (p) => pendingUploadPassageKey(p.record) === key
  );
}

/**
 * Existing pending row id for this plan/passage/artifact/file identity, if
 * any (no path comparison — TT-7365). Lets a retried Save reuse the same row
 * instead of appending a new one each time `writeFileLocal` stages the same
 * recording under a new versioned local path.
 *
 * Requires a non-empty `passageId`, same as `hasPendingUploadForPassage`
 * (TT-7366): without a passage to scope it, distinct project/section-level
 * resources can share planId + a blank passageId + a common artifact type +
 * a generic recorded filename, and matching on identity alone would merge
 * unrelated uploads (PR #603 review).
 */
export function findPendingUploadIdForIdentity(
  identity: PendingUploadIdentity
): string | undefined {
  if (!identity.passageId) return undefined;
  const key = pendingUploadIdentityKey(identity);
  return loadPendingMediaUploads().find(
    (p) => pendingUploadIdentityKey(p.record) === key
  )?.id;
}

export function removeMatchingPendingUploads(
  identity: PendingUploadIdentity
): number {
  const key = pendingUploadIdentityKey(identity);
  const items = loadPendingMediaUploads();
  const next = items.filter((p) => pendingUploadIdentityKey(p.record) !== key);
  savePendingMediaUploads(next);
  return items.length - next.length;
}

export function appendPendingMediaUpload(
  entry: Omit<PendingUploadRecord, 'id' | 'failedAt'> & {
    id?: string;
    failedAt?: string;
  }
): PendingUploadRecord {
  const full: PendingUploadRecord = {
    id: entry.id ?? randomId(),
    failedAt: entry.failedAt ?? new Date().toISOString(),
    localAbsolutePath: entry.localAbsolutePath,
    fileSize: entry.fileSize,
    uploadType: entry.uploadType,
    record: entry.record,
    ...(entry.restore ? { restore: entry.restore } : {}),
    offlineId: entry.offlineId ?? randomId(),
    ...(entry.audioSentTo ? { audioSentTo: entry.audioSentTo } : {}),
    ...(entry.keptMediafileId
      ? { keptMediafileId: entry.keptMediafileId }
      : {}),
  };
  const next = loadPendingMediaUploads().filter((p) => {
    const samePath =
      (p.localAbsolutePath || '') === (full.localAbsolutePath || '');
    const sameMeta =
      p.record.planId === full.record.planId &&
      p.record.originalFile === full.record.originalFile &&
      (p.record.passageId || '') === (full.record.passageId || '');
    return !(samePath && sameMeta);
  });
  next.push(full);
  savePendingMediaUploads(next);
  return full;
}

export function updatePendingMediaUpload(
  id: string,
  patch: Partial<
    Pick<
      PendingUploadRecord,
      | 'localAbsolutePath'
      | 'fileSize'
      | 'record'
      | 'uploadType'
      | 'restore'
      | 'offlineId'
      | 'audioSentTo'
      | 'keptMediafileId'
    >
  >
): PendingUploadRecord | undefined {
  const items = loadPendingMediaUploads();
  const idx = items.findIndex((p) => p.id === id);
  if (idx < 0) return undefined;
  const updated: PendingUploadRecord = {
    ...items[idx],
    ...patch,
    failedAt: new Date().toISOString(),
  };
  const next = [...items];
  next[idx] = updated;
  savePendingMediaUploads(next);
  return updated;
}

/** TT-7909: a Retry resends the same take, so it keeps the offline id and PUT
 *  note. A Save reusing a row (TT-7365) may be a new recording: it keeps the
 *  id only if the size is unchanged, and drops the note so audio is sent. */
export function pendingUploadOfflineFields(
  rowId: string | undefined,
  fileSize: number,
  isRetry: boolean
): Pick<PendingUploadRecord, 'offlineId' | 'audioSentTo'> {
  const row = rowId
    ? loadPendingMediaUploads().find((p) => p.id === rowId)
    : undefined;
  if (isRetry) {
    return {
      offlineId: row?.offlineId ?? randomId(),
      audioSentTo: row?.audioSentTo,
    };
  }
  const sameTake = row?.offlineId && row.fileSize === fileSize;
  return {
    offlineId: sameTake ? row.offlineId : randomId(),
    audioSentTo: undefined,
  };
}

/** Audio reached S3, so a retry getting the same row back skips the PUT
 *  (TT-7909), and the row is no longer a kept empty row a Dismiss would
 *  delete (TT-7907). */
export function markPendingUploadAudioSent(
  id: string,
  mediafileId: string
): void {
  const items = loadPendingMediaUploads();
  if (!items.some((p) => p.id === id)) return;
  savePendingMediaUploads(
    items.map((p) =>
      p.id === id
        ? { ...p, audioSentTo: mediafileId, keptMediafileId: undefined }
        : p
    )
  );
}

/** Also queues the delete of the row a failed PUT kept (TT-7907); the caller
 *  flushes. Reads the row as stored now, so a stale Dismiss of a row a retry
 *  already finished does nothing. */
export function dismissPendingMediaUpload(id: string): void {
  const row = loadPendingMediaUploads().find((p) => p.id === id);
  if (!row) return;
  removePendingMediaUpload(id);
  if (isServerMediafileId(row.keptMediafileId))
    queueKeptRowDelete(row.keptMediafileId);
}

/** Drops the passage's pending uploads and queues kept-row deletes as Dismiss
 *  does (TT-7907). `keep`: ids of takes just stored; a row whose audio went to
 *  one is the new take, and its own upload removes it. */
export function clearPendingUploads(
  keyMap: RecordKeyMap,
  planId: string,
  passageId: string,
  filter?: (record: PendingUploadMediaRecord) => boolean,
  { keep = [] }: { keep?: readonly string[] } = {}
): void {
  const key = pendingUploadPassageKey({
    ...pendingUploadIds(keyMap, planId, passageId),
    artifactTypeId: null,
  });
  loadPendingMediaUploads()
    .filter(
      (p) =>
        pendingUploadPassageKey(p.record) === key &&
        !(p.audioSentTo && keep.includes(p.audioSentTo)) &&
        (!filter || filter(p.record))
    )
    .forEach((p) => {
      removePendingMediaUpload(p.id);
      if (isServerMediafileId(p.keptMediafileId))
        queueKeptRowDelete(p.keptMediafileId);
      void evictMediaCache(p.localAbsolutePath);
    });
}

export function removePendingMediaUpload(id: string): void {
  const next = loadPendingMediaUploads().filter((p) => p.id !== id);
  savePendingMediaUploads(next);
}

export function pendingMediaUploadCount(): number {
  return loadPendingMediaUploads().length;
}
