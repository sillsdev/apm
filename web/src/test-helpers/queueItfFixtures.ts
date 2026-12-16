import JSZip from 'jszip';
import Memory from '@orbit/memory';
import { RecordKeyMap, RecordSchema } from '@orbit/records';
import type {
  InitializedRecord,
  RecordIdentity,
  RecordOperation,
} from '@orbit/records';
import type { Task } from '@orbit/core';
import {
  closeLocalMediaDb,
  LOCAL_MEDIA_DB_NAME,
  putLocalMediaBlob,
} from '../utils/localMediaBlobStore';
import { localMediaPath } from '../utils/localMediaPath';
import { createZipStore } from '../../../electron/main/zipStore';
import type { QueueItf } from '../store/importexport/buildQueueItf';
import type { ItfZipApi } from '../store/importexport/webZip';

/**
 * Fixtures for the queue ITF tests (TT-7912): a memory source with server
 * rows, queued update tasks, Upload Pending takes, and readers for the zip
 * as the server's sync import sees it.
 */
export const SOURCE_DATE = '2024-01-01T00:00:00.000Z';

export const schema = new RecordSchema({
  version: 12,
  models: {
    plan: {
      keys: { remoteId: {} },
      attributes: { name: { type: 'string' } },
    },
    section: {
      keys: { remoteId: {} },
      attributes: { name: { type: 'string' } },
      relationships: { plan: { kind: 'hasOne', type: 'plan' } },
    },
    passage: {
      keys: { remoteId: {} },
      attributes: { reference: { type: 'string' }, state: { type: 'string' } },
      relationships: { section: { kind: 'hasOne', type: 'section' } },
    },
    mediafile: {
      keys: { remoteId: {} },
      attributes: {
        audioUrl: { type: 'string' },
        originalFile: { type: 'string' },
        s3file: { type: 'string' },
        contentType: { type: 'string' },
        versionNumber: { type: 'number' },
        dateCreated: { type: 'string' },
        dateUpdated: { type: 'string' },
      },
      relationships: {
        plan: { kind: 'hasOne', type: 'plan' },
        passage: { kind: 'hasOne', type: 'passage' },
        sourceMedia: { kind: 'hasOne', type: 'mediafile' },
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    discussion: {
      keys: { remoteId: {} },
      attributes: { subject: { type: 'string' } },
      relationships: { mediafile: { kind: 'hasOne', type: 'mediafile' } },
    },
    user: {
      keys: { remoteId: {} },
      attributes: {
        givenName: { type: 'string' },
        familyName: { type: 'string' },
        name: { type: 'string' },
        phone: { type: 'string' },
        dateUpdated: { type: 'string' },
      },
    },
  },
});

export const id = (type: string, i: string): RecordIdentity => ({
  type,
  id: i,
});
export const one = (type: string, i: string) => ({ data: id(type, i) });

export const rec = (
  type: string,
  i: string,
  remote: string | undefined,
  attributes: Record<string, unknown>,
  relationships: Record<string, { data: RecordIdentity }> = {}
): InitializedRecord => ({
  type,
  id: i,
  ...(remote ? { keys: { remoteId: remote } } : {}),
  attributes,
  relationships,
});

/** An Upload Pending take: a local-only mediafile whose id is its blob key. */
export const localTake = (key: string, originalFile: string) =>
  rec(
    'mediafile',
    key,
    undefined,
    {
      audioUrl: localMediaPath(key),
      originalFile,
      contentType: 'audio/webm',
      versionNumber: 1,
      dateCreated: '2024-02-01T00:00:00.000Z',
    },
    { plan: one('plan', 'pl1'), passage: one('passage', 'ps1') }
  );

export const audio = Uint8Array.from([1, 2, 3, 250]);

let next = 0;

/** Task ids restart at t1. */
export const resetTaskIds = () => {
  next = 0;
};

export const task = (...operations: RecordOperation[]): Task => ({
  type: 'update',
  data: { id: `t${++next}`, operations, options: {} },
});

export const queue = (...tasks: Task[]) => ({
  requestQueue: { entries: tasks, reified: Promise.resolve() },
});

/** Memory holding server rows (plan 201, section 301, passage 401, mediafile 901, user 7) plus `extra`. */
export const setup = async (extra: InitializedRecord[] = []) => {
  const keyMap = new RecordKeyMap();
  const memory = new Memory({ schema, keyMap });
  const rows = [
    rec('plan', 'pl1', '201', { name: 'Plan' }),
    rec('section', 's1', '301', { name: 'Sec' }, { plan: one('plan', 'pl1') }),
    rec('passage', 'ps1', '401', { reference: '1:1', state: 'noMedia' }),
    rec('mediafile', 'mf1', '901', {
      audioUrl: 'https://s3/x.mp3',
      originalFile: 'x.mp3',
    }),
    rec('user', 'u1', '7', {
      givenName: 'Old',
      familyName: 'Smith',
      name: 'Old Smith',
      phone: '555',
      dateUpdated: '2023-01-01T00:00:00.000Z',
    }),
    ...extra,
  ];
  await memory.sync((t) => rows.map((r) => t.addRecord(r)));
  for (const r of rows) if (r.keys) keyMap.pushRecord(r);
  return memory;
};

export const putTake = (key: string, status: 'uploadPending' | 'cloudBacked') =>
  putLocalMediaBlob({
    clientTempId: key,
    projectId: 'p1',
    status,
    blob: new Blob([audio], { type: 'audio/webm' }),
  });

export interface Resource {
  type: string;
  id: string;
  attributes?: Record<string, unknown>;
  relationships?: Record<string, { data: { type: string; id: string } }>;
}

export const open = async (itf: QueueItf) => {
  const zip = await JSZip.loadAsync(itf.buffer);
  const names = Object.keys(zip.files);
  const text = async (name: string) => {
    const f = zip.file(name);
    if (!f) throw new Error(`no entry ${name}`);
    return f.async('string');
  };
  const table = async (name: string): Promise<Resource[]> =>
    (JSON.parse(await text(name)) as { data: Resource[] }).data;
  const bytes = async (name: string) => zip.file(name)?.async('uint8array');
  return { names, text, table, bytes };
};

/** Desktop: the real main-process (adm-zip) zip code behind the IPC calls. */
export const desktopZip = (): ItfZipApi => {
  const store = createZipStore();
  return {
    zipOpen: async (fullPath) => store.zipOpen(fullPath),
    zipAddFile: async (...a) => store.zipAddFile(...a),
    zipAddJson: async (...a) => store.zipAddJson(...a),
    zipAddZip: async (...a) => store.zipAddZip(...a),
    zipAddLocal: async (...a) => store.zipAddLocal(...a),
    // IPC structured clone delivers the Buffer as a Uint8Array.
    zipToBuffer: async (z) => new Uint8Array(store.zipToBuffer(z)),
    zipWrite: async (z, where) => store.zipWrite(z, where),
    zipClose: async (z) => store.zipClose(z),
  };
};

export const find = (rows: Resource[], i: string) =>
  rows.find((r) => r.id === i);

/** Drops the Local Media Blob database between tests. */
export const clearLocalMediaDb = async () => {
  closeLocalMediaDb();
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(LOCAL_MEDIA_DB_NAME);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
};
