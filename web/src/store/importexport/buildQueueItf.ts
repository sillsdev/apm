import type Memory from '@orbit/memory';
import type { Task } from '@orbit/core';
import { JSONAPISerializers } from '@orbit/jsonapi';
import type { InitializedRecord, RecordIdentity } from '@orbit/records';
import { staticFiles, updateableFiles } from '../../crud/fileOrder';
import { isLocalOnlyMediafile } from '../../crud/localOnlyMedia';
import { getSerializer } from '../../serializers/getSerializer';
import { currentDateTime } from '../../utils/currentDateTime';
import { getLocalMediaBlob } from '../../utils/localMediaBlobStore';
import {
  localMediaIdFromPath,
  localMediaPath,
} from '../../utils/localMediaPath';
import { LocalKey, localUserKey } from '../../utils/localUserKey';
import { logError, Severity } from '../../utils/logErrorService';
import bugsnagClient from '../../auth/bugsnagClient';
import { queuedTaskId } from '../../utils/remoteQueueHold';
import { desktopApi } from './exportBackend';
import {
  collectQueueChanges,
  heldBackKeys,
  PROFILE_TYPE,
  SYNC_WRITABLE_TYPES,
  type QueueChange,
} from './queueChanges';
import { createWebZip, type ItfZipApi } from './webZip';

/**
 * TT-7912 (decision R1): the sync ITF for an online session (web or desktop)
 * that lost its connection, built from the remote source's queued updates
 * plus the web's local-only takes, which never enter that queue
 * (localOnlyMedia). The server's sync import (lambda OfflineDataService
 * ProcessSyncFileAsync) takes it as one direct sync archive: markers and
 * data/ at the root. Desktop offline mode keeps the snapshot export
 * (exportItfSync / exportWebItfSync).
 */
export interface QueueItf {
  buffer: Uint8Array;
  fileName: string;
  /** Every record the ITF writes (Orbit identities). */
  records: RecordIdentity[];
  /**
   * Local Media Blob keys of the Upload Pending takes inside. Mark them
   * Cloud-backed only after the server confirms the import.
   */
  uploadPendingKeys: string[];
  /**
   * Transform ids of the queued tasks the ITF fully carries (queueChanges
   * `taskIds`). Every other task replays per item after the import.
   */
  taskIds: string[];
  /** Every task in the queue at the build; later ones wait for the pull. */
  queuedIds: string[];
}

/** The part of the JSON:API remote this reads. */
export interface QueueSource {
  requestQueue: {
    entries: readonly Task[];
    /** A persisted queue reports no tasks until it is reified. */
    reified: Promise<void>;
  };
}

export interface BuildQueueItfArgs {
  memory: Memory;
  remote: QueueSource | undefined;
  /**
   * The server reports a conflict for a row it changed after this. Defaults
   * to the last data-changes time, `localUserKey(LocalKey.time)`.
   */
  sourceDate?: string;
  /** Defaults to Electron's zip IPC on desktop, jszip on web. */
  zip?: ItfZipApi;
  /**
   * Where the built archive is kept, so a retry of the same backlog sends the
   * same file and its multipart upload resumes (queueItfArchiveStore).
   */
  archives?: QueueItfArchives;
}

/** A built archive, and what backlog it holds. */
export interface KeptQueueItf {
  fingerprint: string;
  buffer: Uint8Array;
  fileName: string;
}

export interface QueueItfArchives {
  /** The kept archive when it holds this fingerprint's backlog. */
  load: (fingerprint: string) => Promise<KeptQueueItf | undefined>;
  save: (archive: KeptQueueItf) => Promise<void>;
}

/** Used when no data-changes time is stored: every server change is then reported. */
const EARLIEST_SOURCE_DATE = '1970-01-01T00:00:00.000Z';
const MEDIA_FOLDER = 'media';
const PROFILE_SKIPPED = 'dateUpdated';

const lastDataChanges = (): string => {
  const stored =
    typeof localStorage === 'undefined'
      ? null
      : localStorage.getItem(localUserKey(LocalKey.time));
  return stored && !Number.isNaN(Date.parse(stored))
    ? stored
    : EARLIEST_SOURCE_DATE;
};

/** The server's sort letter per table (TableOrder); GetFileProject reads data/D_projects.json. */
const sortOf = new Map<string, string>(
  [...updateableFiles, ...staticFiles].map((f) => [f.table, f.sort])
);

const keyOf = (r: RecordIdentity) => `${r.type}:${r.id}`;

/** A take's audio: the blob key, and the zip entry name CopyMediaFile looks up. */
interface TakeAudio {
  blobKey: string;
  name: string;
  uploadPending: boolean;
}

const isIdentity = (value: unknown): value is RecordIdentity =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as RecordIdentity).type === 'string' &&
  typeof (value as RecordIdentity).id === 'string';

const hasOneLinks = (memory: Memory, rec: InitializedRecord) => {
  const defs = memory.schema.getModel(rec.type).relationships ?? {};
  const links: Record<string, RecordIdentity | null> = {};
  for (const [rel, value] of Object.entries(rec.relationships ?? {})) {
    const data: unknown = value?.data;
    if (defs[rel]?.kind !== 'hasOne') continue;
    if (data === null) links[rel] = null;
    else if (isIdentity(data)) links[rel] = { type: data.type, id: data.id };
  }
  return links;
};

const serverIdIn = (memory: Memory) => (r: RecordIdentity) => {
  const fromKeyMap = memory.keyMap?.idToKey(r.type, 'remoteId', r.id);
  if (fromKeyMap) return fromKeyMap;
  // The backup rebuilds the keyMap from the records' own keys.
  const remoteId = memory.cache.getRecordSync(r)?.keys?.remoteId;
  return typeof remoteId === 'string' && remoteId ? remoteId : undefined;
};

/**
 * Web: local-only takes (Upload Pending recordings) become new mediafile rows
 * under their local id, with their audio from the Local Media Blob store.
 * A take whose audio isn't on this device, or that is linked with a record a
 * held-back task adds, is left for the Upload Pending drain.
 */
async function addLocalTakes(
  memory: Memory,
  changes: Map<string, QueueChange>,
  heldNew: readonly RecordIdentity[]
): Promise<TakeAudio[]> {
  const takes: TakeAudio[] = [];
  const names = new Set<string>();
  const localOnly = memory.cache
    .getRecordsSync('mediafile')
    .filter((mf) => isLocalOnlyMediafile(memory, mf.id));
  const held = heldBackKeys(heldNew, localOnly, (r) => {
    const found = memory.cache.getRecordSync(r);
    return found ? Object.values(hasOneLinks(memory, found)) : [];
  });
  for (const mf of localOnly) {
    const attributes = { ...(mf.attributes ?? {}) };
    const audioUrl = attributes.audioUrl;
    if (held.has(keyOf(mf)) || typeof audioUrl !== 'string') continue;
    const blobKey = localMediaIdFromPath(audioUrl);
    const blob = blobKey ? await getLocalMediaBlob(blobKey) : undefined;
    if (!blob) continue;
    delete attributes.audioUrl; // CopyMediaFile sets it from the copied file
    const original =
      typeof attributes.originalFile === 'string'
        ? attributes.originalFile
        : '';
    // CopyMediaFile matches the entry Name to s3file, then original-file.
    let name = original;
    if (!name || names.has(name)) {
      name = `${mf.id}-${original || 'audio'}`;
      attributes.s3file = name;
    }
    names.add(name);
    changes.set(keyOf(mf), {
      record: { type: mf.type, id: mf.id },
      serverId: undefined,
      isNew: true,
      archived: false,
      attributes,
      relationships: hasOneLinks(memory, mf),
    });
    takes.push({
      blobKey: blob.key,
      name,
      uploadPending: blob.status === 'uploadPending',
    });
  }
  return takes;
}

/** The hasOne links to a mediafile, per writable table. */
const mediafileLinks = (memory: Memory) =>
  Object.entries(memory.schema.models)
    .filter(([type]) => SYNC_WRITABLE_TYPES.has(type))
    .map(([type, model]) => ({
      type,
      rels: Object.entries(model.relationships ?? {})
        .filter(([, d]) => d.kind === 'hasOne' && d.type === 'mediafile')
        .map(([rel]) => rel),
    }))
    .filter((t) => t.rels.length > 0);

/**
 * Links to a local-only take never enter the remote queue (splitLocalOnlyOps
 * keeps them on this device), so they are read from memory: every hasOne link
 * to an included take. A row the server can't find was made on this device
 * and its whole create waited for the take (e.g. a prompt's section
 * resource), so it goes as a new row.
 */
function addLinksToTakes(
  memory: Memory,
  changes: Map<string, QueueChange>,
  takeIds: ReadonlySet<string>,
  serverId: (r: RecordIdentity) => string | undefined
) {
  if (takeIds.size === 0) return;
  const linkTo = (
    rec: InitializedRecord,
    rel: string,
    take: RecordIdentity
  ) => {
    const existing = changes.get(keyOf(rec));
    if (existing?.archived) return;
    const id = serverId(rec);
    const c: QueueChange = existing ?? {
      record: { type: rec.type, id: rec.id },
      serverId: id,
      isNew: !id,
      archived: false,
      attributes: id ? {} : { ...(rec.attributes ?? {}) },
      relationships: id ? {} : hasOneLinks(memory, rec),
    };
    c.relationships[rel] = take;
    changes.set(keyOf(rec), c);
  };
  for (const { type, rels } of mediafileLinks(memory)) {
    for (const rec of memory.cache.getRecordsSync(type)) {
      const links = hasOneLinks(memory, rec);
      for (const rel of rels) {
        const target = links[rel];
        if (target && takeIds.has(target.id)) linkTo(rec, rel, target);
      }
    }
  }
}

interface Resource {
  type: string;
  id: string;
  attributes?: Record<string, unknown>;
  relationships?: Record<string, { data: { type: string; id: string } | null }>;
}

/** Writes a change as the JSON:API resource the server imports. */
function resourceWriter(
  memory: Memory,
  serverId: (r: RecordIdentity) => string | undefined
) {
  const ser = getSerializer(memory);
  const typeSer = ser.serializerFor(JSONAPISerializers.ResourceType);
  const fieldSer = ser.serializerFor(JSONAPISerializers.ResourceField);
  if (!typeSer || !fieldSer) throw new Error('no JSON:API field serializers');
  const typeName = (type: string) => String(typeSer.serialize(type));
  const idOf = (r: RecordIdentity) => serverId(r) ?? r.id;

  const attributesOf = (c: QueueChange): Record<string, unknown> => {
    if (c.archived) return { archived: true };
    let attributes = c.attributes;
    if (c.record.type === PROFILE_TYPE) {
      // UpdateUsers overwrites every profile field, so send them all, but
      // not date-updated: it skips a user whose date matches the server's.
      attributes = {
        ...(memory.cache.getRecordSync(c.record)?.attributes ?? {}),
      };
      delete attributes[PROFILE_SKIPPED];
    }
    return ser.serialize({ ...c.record, attributes }).attributes ?? {};
  };

  return (c: QueueChange): Resource => {
    const resource: Resource = {
      type: typeName(c.record.type),
      id: c.serverId ?? c.record.id,
    };
    const attributes = attributesOf(c);
    if (Object.keys(attributes).length > 0) resource.attributes = attributes;
    const rels = Object.entries(c.relationships);
    if (c.archived || rels.length === 0) return resource;
    resource.relationships = {};
    for (const [rel, target] of rels) {
      const field = String(fieldSer.serialize(rel, { type: c.record.type }));
      resource.relationships[field] = {
        data: target && { type: typeName(target.type), id: idOf(target) },
      };
    }
    return resource;
  };
}

/** Nothing to write: e.g. only a replaceKey. */
const isEmpty = (c: QueueChange) =>
  !c.isNew &&
  !c.archived &&
  c.record.type !== PROFILE_TYPE &&
  Object.keys(c.attributes).length === 0 &&
  Object.keys(c.relationships).length === 0;

const platformZip = (): ItfZipApi =>
  desktopApi() ??
  createWebZip(async (full) => {
    const key = localMediaIdFromPath(full);
    const row = key ? await getLocalMediaBlob(key) : undefined;
    if (!row) throw new Error(`no Local Media Blob for ${full}`);
    return new Uint8Array(await row.blob.arrayBuffer());
  });

const queueFileName = () =>
  `apm_queue_${currentDateTime().replace(/\D/g, '').slice(0, 14)}.itf`;

/**
 * Builds the queue ITF (see QueueItf). Changes nothing: the caller clears the
 * carried tasks and marks the takes Cloud-backed after a confirmed import.
 * Resolves undefined when there is nothing to send.
 */
const hex = (digest: ArrayBuffer) =>
  Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');

const sha256Hex = async (bytes: ArrayBuffer | Uint8Array) =>
  hex(await crypto.subtle.digest('SHA-256', bytes as BufferSource));

/**
 * Identifies everything the archive holds except when it was made: the same
 * fingerprint means the same backlog, so the kept archive can be sent again.
 * A take's audio is hashed, since a retried Save reuses its blob key.
 */
const backlogFingerprint = async (backlog: {
  sourceDate: string;
  version: number;
  taskIds: string[];
  tables: Map<string, unknown[]>;
  takes: TakeAudio[];
}) => {
  const audio: string[][] = [];
  for (const take of backlog.takes) {
    const row = await getLocalMediaBlob(take.blobKey);
    const digest = row ? await sha256Hex(await row.blob.arrayBuffer()) : '';
    audio.push([take.blobKey, take.name, digest]);
  }
  const text = JSON.stringify({
    sourceDate: backlog.sourceDate,
    version: backlog.version,
    taskIds: backlog.taskIds,
    tables: [...backlog.tables],
    audio,
  });
  return sha256Hex(new TextEncoder().encode(text));
};

/** A kept-archive failure costs only a fresh build; report and carry on. */
const archiveFailed = (step: string) => (err: unknown) => {
  logError(
    Severity.info,
    bugsnagClient,
    `queue ITF archive ${step} failed: ${String(err)}`
  );
  return undefined;
};

export async function buildQueueItf({
  memory,
  remote,
  sourceDate = lastDataChanges(),
  zip: zipApi = platformZip(),
  archives,
}: BuildQueueItfArgs): Promise<QueueItf | undefined> {
  const queue = remote?.requestQueue;
  if (queue) await queue.reified;
  const serverId = serverIdIn(memory);
  const collected = collectQueueChanges(queue?.entries ?? [], {
    schema: memory.schema,
    serverId,
  });
  const changes = new Map(collected.changes.map((c) => [keyOf(c.record), c]));
  const takes = await addLocalTakes(memory, changes, collected.heldNew);
  const takeIds = new Set(
    [...changes.values()]
      .filter((c) => c.record.type === 'mediafile' && c.isNew)
      .map((c) => c.record.id)
  );
  addLinksToTakes(memory, changes, takeIds, serverId);
  const sent = [...changes.values()].filter((c) => !isEmpty(c));
  if (sent.length === 0) return undefined;

  const write = resourceWriter(memory, serverId);
  const tables = new Map<string, ReturnType<typeof write>[]>();
  for (const c of sent) {
    const rows = tables.get(c.record.type) ?? [];
    rows.push(write(c));
    tables.set(c.record.type, rows);
  }

  const carried = {
    records: sent.map((c) => c.record),
    uploadPendingKeys: takes
      .filter((t) => t.uploadPending)
      .map((t) => t.blobKey),
    taskIds: collected.taskIds,
    queuedIds: (queue?.entries ?? [])
      .map(queuedTaskId)
      .filter((id): id is string => id !== undefined),
  };
  const fingerprint = archives
    ? await backlogFingerprint({
        sourceDate,
        version: memory.schema.version,
        taskIds: collected.taskIds,
        tables,
        takes,
      })
    : undefined;
  if (archives && fingerprint) {
    const kept = await archives.load(fingerprint).catch(archiveFailed('load'));
    if (kept)
      return { buffer: kept.buffer, fileName: kept.fileName, ...carried };
  }

  const zip = await zipApi.zipOpen();
  try {
    await zipApi.zipAddFile(zip, 'SILTranscriber', sourceDate, 'Imported Date');
    await zipApi.zipAddFile(
      zip,
      'SILTranscriberOffline',
      currentDateTime(),
      'Check Format and Date'
    );
    await zipApi.zipAddFile(
      zip,
      'Version',
      String(memory.schema.version),
      'IndexedDB Version'
    );
    for (const [type, rows] of tables) {
      const table = `${type}s`;
      // Same encoding as electronExport: a JSON string of the document.
      const json = JSON.stringify({ data: rows });
      await zipApi.zipAddJson(
        zip,
        `data/${sortOf.get(type) ?? 'Z'}_${table}.json`,
        JSON.stringify(json),
        table
      );
    }
    for (const take of takes) {
      await zipApi.zipAddLocal(
        zip,
        localMediaPath(take.blobKey),
        MEDIA_FOLDER,
        take.name
      );
    }
    const buffer = new Uint8Array(await zipApi.zipToBuffer(zip));
    const fileName = queueFileName();
    if (archives && fingerprint)
      await archives
        .save({ fingerprint, buffer, fileName })
        .catch(archiveFailed('save'));
    return { buffer, fileName, ...carried };
  } finally {
    await zipApi.zipClose(zip);
  }
}
