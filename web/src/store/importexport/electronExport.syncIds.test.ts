/** TT-7928: sync-import ITFs (ITF, ITF backup, ITFSYNC) carry offline records
 * and links to them by local id. PTF / full backup keep server ids: the
 * device imports those itself and reads ids as server ids. */
import Memory from '@orbit/memory';
import {
  RecordKeyMap,
  RecordSchema,
  type InitializedRecord,
} from '@orbit/records';
import type { JSONAPIResourceSerializer } from '@orbit/jsonapi';

let mockTableRecs: (table: string) => InitializedRecord[] = () => [];
jest.mock('./exportTableRecs', () => ({
  createExportCollector: () => ({
    getTableRecs: (info: { table: string }) => mockTableRecs(info.table),
    supportingProjects: () => [],
    supportingOrgs: () => [],
  }),
}));

let mockStore: Record<string, InitializedRecord[]> = {};
jest.mock('../../crud/tryFindRecord', () => ({
  findRecords: (_m: unknown, type: string) => mockStore[type] ?? [],
  findRecord: (_m: unknown, type: string, id: string) =>
    (mockStore[type] ?? []).find((r) => r.id === id),
}));
jest.mock('../../crud/syncToMemory', () => ({
  backupToMemory: jest.fn(),
}));
jest.mock('../../crud', () => ({
  related: jest.requireActual('../../crud/related').related,
  remoteId: jest.requireActual('../../crud/remoteId').remoteId,
  remoteIdGuid: () => undefined,
  findRecord: (_m: unknown, type: string, id: string) =>
    (mockStore[type] ?? []).find((r) => r.id === id),
  updateableFiles: jest.requireActual('../../crud/fileOrder').updateableFiles,
  staticFiles: jest.requireActual('../../crud/fileOrder').staticFiles,
  nameFromTemplate: jest.fn(),
  getMediaEaf: jest.fn(),
  VernacularTag: null,
}));
let mockSer: JSONAPIResourceSerializer | undefined;
jest.mock('../../serializers/getSerializer', () => ({
  getSerializer: () => mockSer,
}));
jest.mock('../../utils', () => ({
  dataPath: async (p: string) => 'C:/data/' + p,
  cleanExportFileName: (s: string) => s,
  currentDateTime: () => '2026-11-25T00:00:00.000Z',
  PathType: {
    AVATARS: 'avatars',
    LOGOS: 'logos',
    MEDIA: 'media',
    FONTS: 'fonts',
  },
  createFolder: jest.fn(),
  createPathFolder: jest.fn(),
}));

const api = {
  zipOpen: jest.fn(async () => 'z'),
  zipClose: jest.fn(async () => undefined),
  zipAddFile: jest.fn(),
  zipAddJson: jest.fn(),
  zipAddZip: jest.fn(),
  zipAddLocal: jest.fn(),
  zipWrite: jest.fn(),
  zipToBuffer: jest.fn(async () => Buffer.from('itf')),
  exists: jest.fn(async () => false),
  readDir: jest.fn(async () => []),
};
(window as unknown as { api?: unknown }).api = api;

// Imported after window.api is set: the module captures it at load.
import { electronExport } from './electronExport';
import { ExportType } from './types';
import { getSerializer } from '../../serializers/getSerializer';
import { desktopExportBackend } from './exportBackend';
import type { OfflineDelete } from '../../utils/offlineDeletes';

const actualGetSerializer = jest.requireActual(
  '../../serializers/getSerializer'
).getSerializer as typeof getSerializer;

const NEW = '2026-06-01T00:00:00.000Z';
const schema = new RecordSchema({
  models: {
    organization: { keys: { remoteId: {} }, attributes: {} },
    project: {
      keys: { remoteId: {} },
      attributes: { name: { type: 'string' } },
      relationships: {
        organization: { kind: 'hasOne', type: 'organization' },
      },
    },
    mediafile: {
      keys: { remoteId: {} },
      attributes: {
        originalFile: { type: 'string' },
        offlineId: { type: 'string' },
        dateCreated: { type: 'string' },
        dateUpdated: { type: 'string' },
      },
      relationships: {
        sourceMedia: { kind: 'hasOne', type: 'mediafile' },
      },
    },
    section: {
      keys: { remoteId: {} },
      attributes: { name: { type: 'string' }, dateUpdated: { type: 'string' } },
    },
    passage: {
      keys: { remoteId: {} },
      attributes: { dateUpdated: { type: 'string' } },
    },
    intellectualproperty: {
      keys: { remoteId: {} },
      attributes: {
        rightsHolder: { type: 'string' },
        offlineId: { type: 'string' },
        dateCreated: { type: 'string' },
        dateUpdated: { type: 'string' },
      },
      relationships: {
        organization: { kind: 'hasOne', type: 'organization' },
        releaseMediafile: { kind: 'hasOne', type: 'mediafile' },
      },
    },
  },
});

const one = (type: string, id: string) => ({ data: { type, id } });
const project = {
  type: 'project',
  id: 'p1',
  keys: { remoteId: '7' },
  attributes: { name: 'Proj' },
  relationships: { organization: one('organization', 'o1') },
} as InitializedRecord;
const offline = {
  type: 'offlineproject',
  id: 'op1',
  attributes: {
    offlineAvailable: true,
    snapshotDate: '2020-01-01T00:00:00.000Z',
  },
  relationships: { project: one('project', 'p1') },
} as unknown as InitializedRecord;
const ipMedia = {
  type: 'mediafile',
  id: 'mf-local',
  attributes: {
    originalFile: 'speaker_ip.wav',
    offlineId: 'mf-local',
    dateCreated: NEW,
    dateUpdated: NEW,
  },
} as InitializedRecord;
const onlineTake = {
  type: 'mediafile',
  id: 'mf-online',
  keys: { remoteId: '56' },
  attributes: { originalFile: 'take.wav', dateCreated: NEW, dateUpdated: NEW },
  relationships: { sourceMedia: one('mediafile', 'mf-local') },
} as InitializedRecord;
const ip = {
  type: 'intellectualproperty',
  id: 'ip-local',
  attributes: {
    rightsHolder: 'Speaker',
    offlineId: 'ip-local',
    dateCreated: NEW,
    dateUpdated: NEW,
  },
  relationships: {
    organization: one('organization', 'o1'),
    releaseMediafile: one('mediafile', 'mf-local'),
  },
} as InitializedRecord;

/** The JSON written for `table` (zipAddJson's argument is JSON of JSON). */
const written = (table: string) => {
  const call = api.zipAddJson.mock.calls.find(
    (c: unknown[]) => c[3] === table
  ) as unknown[] | undefined;
  if (!call) return undefined;
  const doc = JSON.parse(JSON.parse(call[2] as string) as string) as {
    data: {
      id?: string;
      relationships?: Record<string, { data?: { id?: string } }>;
    }[];
  };
  return doc.data;
};

const run = (
  exportType: ExportType,
  offlineDeletes?: (project: string) => OfflineDelete[]
) =>
  electronExport(
    exportType,
    undefined,
    { keyMap: mockKeyMap } as unknown as Memory,
    undefined,
    'p1',
    'u1',
    'no data',
    'artifact',
    () => offline as never,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    offlineDeletes
      ? { ...desktopExportBackend(), offlineDeletes }
      : desktopExportBackend()
  );

let mockKeyMap: RecordKeyMap;

beforeEach(() => {
  jest.clearAllMocks();
  mockKeyMap = new RecordKeyMap();
  for (const r of [
    { type: 'organization', id: 'o1', keys: { remoteId: '12' } },
    project,
    onlineTake,
  ])
    mockKeyMap.pushRecord(r);
  mockSer = actualGetSerializer(
    new Memory({ schema, keyMap: mockKeyMap }) as Memory
  );
  mockStore = { project: [project], offlineproject: [offline] };
  mockTableRecs = (table) =>
    table === 'mediafile'
      ? [ipMedia, onlineTake]
      : table === 'intellectualproperty'
        ? [ip]
        : [];
});

describe.each([ExportType.ITFSYNC, ExportType.ITF, ExportType.ITFBACKUP])(
  'the %s export sends local ids (TT-7928)',
  (exportType) => {
    it('a record made offline goes under its local id, linked by it', async () => {
      await run(exportType);
      const [ipRow] = written('intellectualpropertys') ?? [];
      expect(ipRow?.id).toBe('ip-local');
      expect(ipRow?.relationships?.['release-mediafile']?.data?.id).toBe(
        'mf-local'
      );
      expect(ipRow?.relationships?.organization?.data?.id).toBe('12');
      const media = written('mediafiles') ?? [];
      expect(media.map((m) => m.id)).toEqual(['mf-local', '56']);
      expect(media[1].relationships?.['source-media']?.data?.id).toBe(
        'mf-local'
      );
    });
  }
);

describe('a full project export keeps server ids only (TT-7928)', () => {
  it('PTF: no local ids are written', async () => {
    await run(ExportType.PTF);
    // records made offline are left out of a full export of an online project
    expect(written('intellectualpropertys') ?? []).toEqual([]);
    const media = written('mediafiles') ?? [];
    expect(media.map((m) => m.id)).toEqual(['56']);
    expect(media[0].relationships?.['source-media']?.data?.id).toBeUndefined();
  });
});

describe('the snapshot ITF sends offline-mode deletes (TT-7904)', () => {
  const deletes: OfflineDelete[] = [
    { project: 'p1', type: 'section', remoteId: '31' },
    { project: 'p1', type: 'passage', remoteId: '41' },
    { project: 'p2', type: 'passage', remoteId: '51' },
  ];
  const forProject = (project: string) =>
    deletes.filter((d) => d.project === project);

  it('writes each as an archived row under its server id', async () => {
    const result = await run(ExportType.ITFSYNC, forProject);
    expect(written('sections')).toEqual([
      { type: 'sections', id: '31', attributes: { archived: true } },
    ]);
    expect(written('passages')).toEqual([
      { type: 'passages', id: '41', attributes: { archived: true } },
    ]);
    // Only this project's deletes, and the caller learns which were sent.
    expect(result?.deletes).toHaveLength(2);
    expect(result?.deletes).toEqual(
      expect.arrayContaining(deletes.slice(0, 2))
    );
  });

  it('sends a project whose only change is a delete', async () => {
    mockTableRecs = () => [];
    const result = await run(ExportType.ITFSYNC, forProject);
    expect(result?.changes).toBe(2);
    expect(api.zipAddZip).toHaveBeenCalledTimes(1);
  });

  it('adds the archived rows after the changed records of the table', async () => {
    const changed = {
      type: 'section',
      id: 's-local',
      attributes: { name: 'New', dateUpdated: NEW },
    } as InitializedRecord;
    mockTableRecs = (table) => (table === 'section' ? [changed] : []);
    await run(ExportType.ITFSYNC, forProject);
    expect((written('sections') ?? []).map((r) => r.id)).toEqual([
      's-local',
      '31',
    ]);
  });

  it.each([ExportType.ITFSYNC, ExportType.ITFBACKUP, ExportType.ITF])(
    'a %s export without them writes none',
    async (exportType) => {
      const result = await run(exportType);
      expect(written('sections')).toBeUndefined();
      expect(result?.deletes).toBeUndefined();
    }
  );
});
