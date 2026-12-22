/**
 * @jest-environment node
 */
// Node environment: fake-indexeddb keeps Node's native Blob through its
// structured clone (jsdom's Blob does not), and adm-zip needs Buffer and fs.
import 'fake-indexeddb/auto';
import fs from 'fs';
import os from 'os';
import nodePath from 'path';

const mockTmp = { dir: '' };

jest.mock('../../auth/bugsnagClient', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../utils/logErrorService', () => ({
  logError: jest.fn(),
  Severity: { info: 0, error: 1, retry: 2 },
}));
// Desktop path helpers read window.api at load; this suite has no window.
jest.mock('../../utils/dataPath', () => ({
  PathType: { MEDIA: 'media', FONTS: 'fonts', AVATARS: 'avatars' },
  dataPath: async (rel: string) =>
    jest.requireActual('path').join(mockTmp.dir, rel),
}));
jest.mock('../../utils', () => ({
  PathType: { MEDIA: 'media', FONTS: 'fonts', AVATARS: 'avatars' },
  dataPath: async (rel: string) =>
    jest.requireActual('path').join(mockTmp.dir, rel),
  cleanExportFileName: jest.requireActual('../../utils/cleanFileName')
    .cleanExportFileName,
  // Fixed so both builds write the same SILTranscriberOffline entry.
  currentDateTime: () => '2024-03-01T00:00:00.000Z',
  createFolder: async () => undefined,
  createPathFolder: async () => undefined,
}));
jest.mock('../../crud', () => ({
  related: jest.requireActual('../../crud/related').related,
  remoteId: jest.requireActual('../../crud/remoteId').remoteId,
  remoteIdGuid: jest.requireActual('../../crud/remoteId').remoteIdGuid,
  updateableFiles: jest.requireActual('../../crud/fileOrder').updateableFiles,
  staticFiles: jest.requireActual('../../crud/fileOrder').staticFiles,
  findRecord: jest.requireActual('../../crud/tryFindRecord').findRecord,
  getMediaEaf: jest.fn(),
  nameFromTemplate: jest.fn(),
  VernacularTag: null,
}));
// The export's reference-text chapters read this key; the real module loads
// the schema, which needs a window.
jest.mock('../../crud/useProjectDefaults', () => ({
  projDefReferenceTexts: 'referenceTexts',
}));
jest.mock('../../crud/syncToMemory', () => ({
  backupToMemory: async () => undefined,
}));
jest.mock('../../serializers/getSerializer', () => ({
  getSerializer: () => ({
    serialize: (r: {
      type: string;
      id: string;
      keys?: { remoteId?: string };
      attributes?: unknown;
    }) => ({
      type: r.type,
      id: r.keys?.remoteId ?? r.id,
      attributes: r.attributes,
    }),
    // syncResource (TT-7928) names relationship fields with it
    serializerFor: () => undefined,
  }),
}));
// The table collector is covered by projectDataExport.test.ts; here each
// project's tables come straight from the fixture.
const mockTables: Record<string, Record<string, unknown[]>> = {};
jest.mock('./exportTableRecs', () => ({
  createExportCollector: () => ({
    getTableRecs: (info: { table: string }, project: { id: string }) =>
      mockTables[project.id]?.[info.table] ?? [],
    supportingProjects: () => [],
    supportingOrgs: () => [],
  }),
}));

import Memory from '@orbit/memory';
import { RecordKeyMap, RecordSchema } from '@orbit/records';
import type { InitializedRecord } from '@orbit/records';
import { createZipStore } from '../../../../electron/main/zipStore';
import { describeZip, type ZipShape } from '../../test-helpers/zipStructure';
import {
  closeLocalMediaDb,
  getLocalMediaBlob,
  LOCAL_MEDIA_DB_NAME,
  putLocalMediaBlob,
} from '../../utils/localMediaBlobStore';
import { localMediaPath } from '../../utils/localMediaPath';
import { related } from '../../crud/related';
import type { MediaFileD, OfflineProject } from '../../model';
import { electronExport } from './electronExport';
import type { ExportBackend } from './exportBackend';
import { ExportType } from './types';
import type { ItfZipApi } from './webZip';
import { exportWebItfSync } from './webItfSync';

const SNAPSHOT = '2024-01-01T00:00:00.000Z';
const OLD = '2023-06-01T00:00:00.000Z';
const NEW = '2024-02-01T00:00:00.000Z';

const schema = new RecordSchema({
  models: {
    project: {
      keys: { remoteId: {} },
      attributes: {
        name: { type: 'string' },
        dateCreated: { type: 'string' },
        dateUpdated: { type: 'string' },
      },
    },
    passage: { keys: { remoteId: {} }, attributes: {} },
    mediafile: {
      keys: { remoteId: {} },
      attributes: {
        audioUrl: { type: 'string' },
        originalFile: { type: 'string' },
        s3file: { type: 'string' },
        offlineId: { type: 'string' },
        dateCreated: { type: 'string' },
        dateUpdated: { type: 'string' },
      },
      relationships: { passage: { kind: 'hasOne', type: 'passage' } },
    },
    offlineproject: {
      attributes: {
        snapshotDate: { type: 'string' },
        offlineAvailable: { type: 'boolean' },
        exportedDate: { type: 'string' },
      },
      relationships: { project: { kind: 'hasOne', type: 'project' } },
    },
  },
});

const rel = (type: string, id: string) => ({ data: { type, id } });

const project = (id: string, remote?: string) => ({
  type: 'project',
  id,
  ...(remote ? { keys: { remoteId: remote } } : {}),
  attributes: { name: `Proj ${id}`, dateCreated: OLD, dateUpdated: OLD },
});

const passage = (id: string, remote: string, updated: string) => ({
  type: 'passage',
  id,
  keys: { remoteId: remote },
  attributes: { reference: id, dateCreated: OLD, dateUpdated: updated },
  relationships: {},
});

/** An offline take: local-only mediafile whose id is its blob key. */
const localTake = (key: string, originalFile: string, psg: string) => ({
  type: 'mediafile',
  id: key,
  attributes: {
    audioUrl: localMediaPath(key),
    originalFile,
    s3file: '',
    offlineId: key,
    dateCreated: NEW,
    dateUpdated: NEW,
  },
  relationships: { passage: rel('passage', psg) },
});

const cloudTake = (id: string, remote: string, updated: string) => ({
  type: 'mediafile',
  id,
  keys: { remoteId: remote },
  attributes: {
    audioUrl: 'https://s3/x.mp3',
    originalFile: 'x.mp3',
    dateCreated: updated,
    dateUpdated: updated,
  },
  relationships: { passage: rel('passage', 'psg-1') },
});

const audio1 = Uint8Array.from([1, 2, 3, 4, 5, 200, 201]);
const audio4 = Uint8Array.from([9, 9, 8, 8, 7]);

let memory: Memory;
let offlineAvailable: boolean;

const offlineProjects = (): OfflineProject[] =>
  ['p1', 'p2', 'p4'].map(
    (p) =>
      ({
        type: 'offlineproject',
        id: `op-${p}`,
        attributes: { snapshotDate: SNAPSHOT, offlineAvailable },
        relationships: { project: rel('project', p) },
      }) as unknown as OfflineProject
  );

const getOfflineProject = (p: unknown) =>
  offlineProjects().find((o) => related(o, 'project') === p) ??
  // Safe: a project with no offline row; the export only reads attributes.
  ({ attributes: {} } as OfflineProject);

const setup = async () => {
  const keyMap = new RecordKeyMap();
  memory = new Memory({ schema, keyMap });
  const projects = [
    project('p1', '101'), // a changed passage and an offline take
    project('p2', '102'), // nothing changed
    project('p3'), // not on the server yet: never in an ITF
    project('p4', '104'), // only an offline take
  ];
  const rows = [...projects, ...offlineProjects()] as InitializedRecord[];
  await memory.sync((t) => rows.map((r) => t.addRecord(r)));
  for (const r of rows) keyMap.pushRecord(r);
  const recs = (...rs: object[]) => rs as InitializedRecord[];
  mockTables.p1 = {
    project: recs(projects[0]),
    passage: recs(passage('psg-1', '501', NEW), passage('psg-2', '502', OLD)),
    mediafile: recs(
      localTake('temp-key-1', 'take1.webm', 'psg-1'),
      cloudTake('mf-old', '900', OLD)
    ),
  };
  mockTables.p2 = {
    project: recs(projects[1]),
    passage: recs(passage('psg-3', '503', OLD)),
  };
  mockTables.p4 = {
    project: recs(projects[3]),
    mediafile: recs(localTake('temp-key-4', 'take4.webm', 'psg-4')),
  };
  // Mediafiles live in memory (local-only takes are recognised there), and
  // keyed records are in the keyMap, as after a backup load.
  const tableRows = Object.values(mockTables).flatMap(
    (t) => Object.values(t).flat() as InitializedRecord[]
  );
  const media = tableRows.filter((r) => r.type === 'mediafile');
  await memory.sync((t) => media.map((r) => t.addRecord(r)));
  for (const r of tableRows) if (r.keys) keyMap.pushRecord(r);

  await putLocalMediaBlob({
    clientTempId: 'temp-key-1',
    projectId: 'p1',
    status: 'uploadPending',
    blob: new Blob([audio1], { type: 'audio/webm' }),
  });
  await putLocalMediaBlob({
    clientTempId: 'temp-key-4',
    projectId: 'p4',
    status: 'uploadPending',
    blob: new Blob([audio4], { type: 'audio/webm' }),
  });
  await putLocalMediaBlob({
    mediafileId: 'mf-old',
    projectId: 'p1',
    status: 'cloudBacked',
    blob: new Blob([Uint8Array.from([5])], { type: 'audio/mpeg' }),
  });
  // The desktop media folder holds the same takes under their file names.
  fs.writeFileSync(nodePath.join(mockTmp.dir, 'take1.webm'), audio1);
  fs.writeFileSync(nodePath.join(mockTmp.dir, 'take4.webm'), audio4);
};

/** Desktop: the real main-process zip code, files from the media folder. */
const desktopBackend = (): ExportBackend => {
  const store = createZipStore();
  const zip: ItfZipApi = {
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
  return {
    zip,
    exists: async (local) => fs.existsSync(local),
    // Desktop names a take's file after its audioUrl, which is originalFile.
    mediaSource: async (mf: MediaFileD) => {
      const local = nodePath.join(mockTmp.dir, mf.attributes.originalFile);
      return { local, name: mf.attributes.originalFile };
    },
    syncAllProjects: false,
  };
};

const desktopItf = async () => {
  const fr = await electronExport(
    ExportType.ITFSYNC,
    undefined,
    memory,
    undefined,
    0,
    0,
    '',
    '',
    getOfflineProject,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    desktopBackend()
  );
  if (!fr?.buffer) throw new Error('desktop ITF has no buffer');
  return new Uint8Array(fr.buffer);
};

const webItf = () =>
  exportWebItfSync({ memory, backup: undefined, getOfflineProject });

const deleteDb = () =>
  new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(LOCAL_MEDIA_DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });

beforeEach(async () => {
  mockTmp.dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'tt7912-itf-'));
  offlineAvailable = true;
  await setup();
});
afterEach(async () => {
  await closeLocalMediaDb();
  await deleteDb();
  fs.rmSync(mockTmp.dir, { recursive: true, force: true });
});

const names = (z: ZipShape | undefined) => z?.entries.map((e) => e.name);
/** Nested ITF names without the snapshot date (local time zone). */
const projectItfs = (z: ZipShape) =>
  names(z)?.map((n) => n.replace(/_\d{4}-\d\d-\d\dT.*\.itf$/, '.itf'));
const entry = (z: ZipShape | undefined, name: string) =>
  z?.entries.find((e) => e.name === name);
const nestedFor = (z: ZipShape, id: string) =>
  z.entries.find((e) => e.name.startsWith(`apm0_${id}_`))?.nested;

describe('exportWebItfSync (TT-7912)', () => {
  it('builds the same ITF structure as the Electron build for the same data', async () => {
    const desktop = await describeZip(await desktopItf());
    const web = await webItf();
    if (!web) throw new Error('web ITF not built');
    expect(await describeZip(web.buffer)).toEqual(desktop);

    // Not vacuous: one nested ITF per changed project, with data and media.
    expect(projectItfs(desktop)).toEqual([
      'apm0_101_Proj_p1.itf',
      'apm0_104_Proj_p4.itf',
    ]);
    expect(names(nestedFor(desktop, '101'))).toEqual([
      'data/D_projects.json',
      'data/G_passages.json',
      'data/H_mediafiles.json',
      'media/take1.webm',
      'SILTranscriber',
      'SILTranscriberOffline',
      'Version',
    ]);
  });

  it('includes only projects with local changes, Offline Available or not (Q10)', async () => {
    offlineAvailable = false;
    const web = await webItf();
    if (!web) throw new Error('web ITF not built');
    const zip = await describeZip(web.buffer);
    expect(projectItfs(zip)).toEqual([
      'apm0_101_Proj_p1.itf',
      'apm0_104_Proj_p4.itf',
    ]);
  });

  it('carries Upload Pending takes with their audio from the blob store (Q9)', async () => {
    const web = await webItf();
    if (!web) throw new Error('web ITF not built');
    const zip = await describeZip(web.buffer);
    expect(entry(nestedFor(zip, '101'), 'media/take1.webm')?.content).toEqual(
      Array.from(audio1)
    );
    expect(entry(nestedFor(zip, '104'), 'media/take4.webm')?.content).toEqual(
      Array.from(audio4)
    );
    const media = JSON.parse(
      String(entry(nestedFor(zip, '101'), 'data/H_mediafiles.json')?.content)
    ).data as { id: string; attributes: { offlineId?: string } }[];
    expect(media.map((m) => [m.id, m.attributes.offlineId])).toEqual([
      ['temp-key-1', 'temp-key-1'],
    ]);
    expect([...web.uploadPendingKeys].sort()).toEqual([
      'temp-key-1',
      'temp-key-4',
    ]);
  });

  it('leaves the blobs Upload Pending: they are marked only after import', async () => {
    await webItf();
    expect((await getLocalMediaBlob('temp-key-1'))?.status).toBe(
      'uploadPending'
    );
  });

  it('lists every record the ITF carries', async () => {
    const web = await webItf();
    const key = (r: { type: string; id: string }) => `${r.type}:${r.id}`;
    expect(web?.records.map(key).sort()).toEqual(
      [
        'mediafile:temp-key-1',
        'mediafile:temp-key-4',
        'passage:psg-1',
        'project:p1',
        'project:p4',
      ].sort()
    );
  });

  it('returns nothing when no project has local changes', async () => {
    mockTables.p1 = { project: mockTables.p1?.project ?? [] };
    mockTables.p4 = { project: mockTables.p4?.project ?? [] };
    await expect(webItf()).resolves.toBeUndefined();
  });
});
