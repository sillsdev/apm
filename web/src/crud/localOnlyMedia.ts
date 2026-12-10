import type Memory from '@orbit/memory';
import type {
  InitializedRecord,
  RecordIdentity,
  RecordKeyMap,
  RecordOperation,
  RecordTransform,
} from '@orbit/records';
import { isLocalMediaPath } from '../utils/localMediaPath';
import { offlineIdOf } from './offlineIdCopy';

/**
 * Web offline recordings (ADR 0016): when a recording cannot reach the server,
 * `useMediaUpload` still creates its Orbit mediafile so later steps (e.g. LWC
 * translation after Careful Speech) can see and play it. That record is
 * **local-only**: its id is the Upload Pending blob key, its `audioUrl` is a
 * `local-media:` path, and it has no server id yet. The Upload Pending drain
 * creates it on the server with that key as `offlineId` (TT-7907), as does a
 * queue-built ITF; when the server row is pulled in, the offline-id rule ends
 * its local-only life: the drain's own copy is removed (`localCopyRemoval`),
 * and a pulled copy is taken over by the local record (`adoptServerCopy`,
 * TT-7913), which then has a server id.
 *
 * Local-only records are never sent through Orbit's remote queue: the server
 * has no row for them, and the drain is what creates one.
 */

type Lookup = Pick<Memory, 'cache'> & { keyMap?: RecordKeyMap };

const hasRemoteId = (memory: Lookup, id: string): boolean =>
  Boolean(memory.keyMap?.idToKey('mediafile', 'remoteId', id));

const audioUrlOf = (rec: Partial<InitializedRecord> | undefined) =>
  (rec?.attributes as { audioUrl?: string } | undefined)?.audioUrl;

/** True for a mediafile that exists only on this device (see module doc). */
export const isLocalOnlyMediafile = (memory: Lookup, id: string): boolean => {
  if (!id || hasRemoteId(memory, id)) return false;
  const rec = memory.cache?.getRecordSync({ type: 'mediafile', id });
  return isLocalMediaPath(audioUrlOf(rec));
};

const relatedIdentities = (op: RecordOperation): RecordIdentity[] => {
  const o = op as {
    relatedRecord?: RecordIdentity | null;
    relatedRecords?: RecordIdentity[];
  };
  return [
    ...(o.relatedRecord ? [o.relatedRecord] : []),
    ...(o.relatedRecords ?? []),
  ];
};

export interface LocalOnlySplit {
  /** The transform to send to the server, or undefined when nothing is left. */
  toSend: RecordTransform | undefined;
  /** Local-only mediafiles this transform removes (their blobs must go too). */
  removedLocalOnly: string[];
  /**
   * Kept-out changes to a take that was already local-only, and links from
   * other records to one: each is replayed once the take has a server row,
   * so offline edits are not lost.
   */
  held: HeldOp[];
}

/** A change kept on this device until `take` (its blob key) is on the server. */
export interface HeldOp {
  take: string;
  op: RecordOperation;
}

/**
 * Splits a memory→remote transform: operations on local-only mediafiles stay
 * on this device. Called from `beforeUpdate`, so a record added by this same
 * transform is not in the cache yet; it is recognised from the addRecord op.
 * Keeps the transform id, so updateError can still roll back by id.
 */
const localIdsIn = (memory: Lookup, ops: RecordOperation[]): Set<string> => {
  const ids = new Set<string>();
  for (const op of ops) {
    const rec = (op as { record?: Partial<InitializedRecord> }).record;
    if (rec?.type !== 'mediafile' || !rec.id) continue;
    const addsLocal =
      op.op === 'addRecord' && isLocalMediaPath(audioUrlOf(rec));
    if (addsLocal || isLocalOnlyMediafile(memory, rec.id)) ids.add(rec.id);
  }
  return ids;
};

export const splitLocalOnlyOps = (
  memory: Lookup,
  transform: RecordTransform
): LocalOnlySplit => {
  const ops = Array.isArray(transform.operations)
    ? transform.operations
    : [transform.operations];
  const localIds = localIdsIn(memory, ops);
  const isLocal = (r: RecordIdentity | undefined) =>
    r?.type === 'mediafile' &&
    (localIds.has(r.id) || isLocalOnlyMediafile(memory, r.id));

  const kept: RecordOperation[] = [];
  const removedLocalOnly: string[] = [];
  const held: HeldOp[] = [];
  // Ops on a take this transform creates are part of that creation, which
  // the drain's POST sends.
  const added = new Set(
    ops
      .filter((op) => op.op === 'addRecord')
      .map((op) => (op as { record: RecordIdentity }).record.id)
  );
  const recordOf = (op: RecordOperation) =>
    (op as { record?: RecordIdentity }).record;
  const keyOf = (r: RecordIdentity) => `${r.type}:${r.id}`;
  // A record this transform creates with a link to a local-only take (e.g.
  // the section resource of a prompt recorded offline) is only complete with
  // that take, so all of its create waits for the take.
  const heldCreates = new Map<string, string>();
  for (const op of ops) {
    const rec = recordOf(op);
    const take = relatedIdentities(op).find(isLocal);
    if (rec && take && added.has(rec.id)) heldCreates.set(keyOf(rec), take.id);
  }
  for (const op of ops) {
    const rec = recordOf(op);
    if (isLocal(rec)) {
      if (op.op === 'removeRecord' && rec) removedLocalOnly.push(rec.id);
      else if (rec && !added.has(rec.id)) held.push({ take: rec.id, op });
      continue;
    }
    const take =
      (rec && heldCreates.get(keyOf(rec))) ??
      relatedIdentities(op).find(isLocal)?.id;
    if (take) {
      // The server can't resolve a local id yet (e.g. a section resource
      // pointing at an offline take).
      held.push({ take, op });
      continue;
    }
    kept.push(op);
  }
  if (kept.length === ops.length) {
    return { toSend: transform, removedLocalOnly, held };
  }
  return {
    toSend: kept.length > 0 ? { ...transform, operations: kept } : undefined,
    removedLocalOnly,
    held,
  };
};

/**
 * Attributes of a take that its upload sets on the server row, or that only
 * mean something on this device (a `local-media:` audio path, the -1 the
 * local record uses for "no id", and so on). A held `updateRecord` of the
 * take re-asserts every attribute of the local-only record, so these are
 * left out of its replay: sent as they are, they overwrite the server's file
 * fields with local ones, or name a row that does not exist (the server then
 * fails to persist the change).
 */
const UPLOAD_OWNED_ATTRIBUTES = new Set([
  'audioUrl',
  's3file',
  'originalFile',
  'contentType',
  'filesize',
  'duration',
  'eafUrl',
  'versionNumber',
  'offlineId',
  'sourceMediaOfflineId',
  'dateCreated',
  'lastModifiedBy',
  'resourcePassageId',
  'planId',
  'artifactTypeId',
  'passageId',
  'userId',
  'recordedbyUserId',
  'recordedByUserId',
  'sourceMediaId',
]);

/**
 * A held `updateRecord` of the take itself, keeping only what the user
 * changed. Its links are left out too: the upload's POST set them, and a
 * link edit is its own held `replaceRelatedRecord`.
 */
const userEditsOf = (rec: Partial<InitializedRecord>) => {
  const attributes = Object.fromEntries(
    Object.entries(rec.attributes ?? {}).filter(
      ([name]) => !UPLOAD_OWNED_ATTRIBUTES.has(name)
    )
  );
  const { relationships: _links, ...rest } = rec;
  return { ...rest, attributes };
};

/**
 * The held changes of one take, ready to replay once it is on the server:
 * every reference to the take names `serverRecordId` instead, the record in
 * memory that now stands for the server row. Replayed through memory.update,
 * they reach the server through the remote queue. Changes to records
 * removed since are left out, and so is a held create the server already
 * has (a queue-built ITF sends it with the take).
 */
export const heldOpsToReplay = (
  memory: Lookup,
  held: HeldOp[],
  serverRecordId: string
): RecordOperation[] => {
  const swap = (take: string) => (r: RecordIdentity) =>
    r.type === 'mediafile' && r.id === take
      ? { type: 'mediafile', id: serverRecordId }
      : r;
  const exists = (r: RecordIdentity) => Boolean(memory.cache?.getRecordSync(r));
  // A create the ITF already sent: the record has a server id, or a pulled
  // row carries its id as offline-id (not adopted yet).
  const onServer = (r: RecordIdentity) =>
    Boolean(memory.keyMap?.idToKey(r.type, 'remoteId', r.id)) ||
    (memory.cache?.getRecordsSync(r.type) ?? []).some(
      (row) => offlineIdOf(row) === r.id
    );
  return held.flatMap(({ take, op }) => {
    const o = op as {
      record?: RecordIdentity;
      relatedRecord?: RecordIdentity | null;
      relatedRecords?: RecordIdentity[];
    };
    const to = swap(take);
    // A change to a record removed since would fail the whole replay.
    if (o.record && !exists(to(o.record))) return [];
    if (op.op === 'addRecord' && o.record && onServer(o.record)) return [];
    const isTake = o.record?.type === 'mediafile' && o.record.id === take;
    const record =
      o.record && op.op === 'updateRecord' && isTake
        ? userEditsOf(o.record as Partial<InitializedRecord>)
        : o.record;
    return {
      ...op,
      ...(o.record && record ? { record: { ...record, ...to(o.record) } } : {}),
      ...(o.relatedRecord ? { relatedRecord: to(o.relatedRecord) } : {}),
      ...(o.relatedRecords ? { relatedRecords: o.relatedRecords.map(to) } : {}),
    } as RecordOperation;
  });
};

/**
 * Upload Pending key `nextUpload` hands back (in its failure `data`) when a
 * web take never reached the server but is saved on this device.
 */
export const savedOnDeviceKey = (data: unknown): string | undefined => {
  const key = (data as { uploadPendingKey?: unknown } | undefined)
    ?.uploadPendingKey;
  return typeof key === 'string' && key !== '' ? key : undefined;
};

/** Server id of the pulled mediafile whose `offlineId` is `key`, if any. */
const remoteIdByOfflineId = (
  memory: Lookup,
  key: string
): string | undefined => {
  const row = memory.cache
    ?.getRecordsSync('mediafile')
    .find((r) => offlineIdOf(r) === key);
  return row
    ? memory.keyMap?.idToKey('mediafile', 'remoteId', row.id)
    : undefined;
};

/**
 * Server id for `id` when it names a mediafile, else `id` unchanged. A take's
 * Upload Pending key resolves through the server row sent with it as
 * `offlineId`, which outlives the local-only record. Returns undefined when
 * `id` is a local-only mediafile not yet on the server, so a recording linked
 * to it must wait.
 */
export const resolveMediafileIdForServer = (
  memory: Lookup,
  id: string | undefined
): string | undefined => {
  if (!id || /^\d+$/.test(id)) return id;
  const remote =
    memory.keyMap?.idToKey('mediafile', 'remoteId', id) ??
    remoteIdByOfflineId(memory, id);
  if (remote) return remote;
  return isLocalOnlyMediafile(memory, id) ? undefined : id;
};

/** The Upload Pending record fields that name other records by id. */
export interface PendingRecordIds {
  passageId?: unknown;
  sourceMediaId?: unknown;
}

/**
 * The Upload Pending record with the ids it names as the server knows them,
 * or undefined while one of them is not on the server yet, so the drain
 * waits for a later pass. A take recorded offline names a record by local id
 * when that record was made offline too: a passage added to the sheet
 * offline (sent by the remote queue), or another take (e.g. the Careful
 * Speech take an LWC translation was recorded against).
 */
export const resolvePendingRecordForServer = <T extends PendingRecordIds>(
  memory: Lookup,
  record: T
): T | undefined => {
  const out = { ...record };
  const passageId = typeof out.passageId === 'string' ? out.passageId : '';
  if (passageId && !/^\d+$/.test(passageId)) {
    const remote = memory.keyMap?.idToKey('passage', 'remoteId', passageId);
    if (remote) out.passageId = remote;
    // Added offline and not sent yet: the remote queue sends it first.
    else if (memory.cache?.getRecordSync({ type: 'passage', id: passageId }))
      return undefined;
  }
  if (out.sourceMediaId) {
    const sourceMediaId = resolveMediafileIdForServer(
      memory,
      String(out.sourceMediaId)
    );
    if (sourceMediaId === undefined) return undefined;
    out.sourceMediaId = sourceMediaId;
  }
  return out;
};
