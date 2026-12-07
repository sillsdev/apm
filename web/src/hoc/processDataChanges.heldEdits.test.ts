/**
 * A web take recorded offline is local-only until the drain sends it; edits
 * to it and links to it are held on its Upload Pending row meanwhile
 * (splitLocalOnlyOps). When the data-changes pull, not the drain, brings the
 * server row in (the drain's own pull failed), the local record adopts it
 * and takes the server's attributes: the held changes are then replayed, so
 * the offline transcription and the section resource link survive.
 */
// The Local Media Blob store is faked in memory: its IndexedDB side is
// covered by completePendingUploadRetry.heldEdits, and jsdom lacks
// structuredClone. The take's row holds the changes.
jest.mock('../utils/localMediaBlobStore', () => {
  const rows = new Map<string, { uploadRequest: unknown }>([
    ['upk-1', { uploadRequest: { uploadType: 'media', record: {} } }],
  ]);
  return {
    getLocalMediaBlob: async (id: string) => rows.get(id),
    updateLocalMediaBlobUploadRequest: async (
      id: string,
      change: (r: unknown) => unknown
    ) => {
      const row = rows.get(id);
      if (row) row.uploadRequest = change(row.uploadRequest);
      return row;
    },
  };
});
jest.mock('../utils/axios', () => ({ axiosGet: jest.fn() }));
jest.mock('../utils', () => ({
  logError: jest.fn(),
  Severity: { error: 'error' },
}));
jest.mock('../store', () => ({}));
jest.mock('../crud', () => {
  const { related } =
    jest.requireActual<typeof import('../crud/related')>('../crud/related');
  const { findRecord } = jest.requireActual<
    typeof import('../crud/tryFindRecord')
  >('../crud/tryFindRecord');
  const { remoteId, remoteIdGuid } =
    jest.requireActual<typeof import('../crud/remoteId')>('../crud/remoteId');
  return {
    related,
    findRecord,
    remoteId,
    remoteIdGuid,
    AcceptInvitation: jest.fn(),
    GetUser: jest.fn(),
    SetUserLanguage: jest.fn(),
  };
});
jest.mock('../crud/syncToMemory', () => ({
  pullRemoteToMemory: jest.fn().mockResolvedValue(undefined),
}));

import MemorySource from '@orbit/memory';
import {
  RecordKeyMap,
  type InitializedRecord,
  type RecordOperation,
  type RecordTransform,
} from '@orbit/records';
import { schema } from '../schema';
import { axiosGet } from '../utils/axios';
import { logError } from '../utils';
import { processDataChanges } from './processDataChanges';
import { findRecord } from '../crud/tryFindRecord';
import { related } from '../crud/related';
import { holdUploadPendingOps } from '../store/upload/uploadPendingHeldOps';

const axiosGetMock = axiosGet as jest.Mock;
const rel = (type: string, id: string) => ({ data: { type, id } });

const KEY = 'upk-1';

async function seed(memory: MemorySource) {
  await memory.sync((t) => [
    t.addRecord({
      type: 'user',
      id: 'me',
      attributes: { name: 'Me' },
      keys: { remoteId: '1' },
    }),
    t.addRecord({
      type: 'mediafile',
      id: KEY,
      attributes: {
        audioUrl: `local-media:${KEY}`,
        transcription: 'offline words',
      },
    }),
    t.addRecord({
      type: 'sectionresource',
      id: 'sr-1',
      keys: { remoteId: '9' },
      attributes: { sequenceNum: 1 },
      relationships: { mediafile: rel('mediafile', KEY) },
    }),
  ]);
  memory.keyMap?.pushRecord({
    type: 'sectionresource',
    id: 'sr-1',
    keys: { remoteId: '9' },
  });
}

/** The row the drain's POST made from the take as it was recorded. */
const serverTake: InitializedRecord = {
  type: 'mediafile',
  id: 'pulled-mf',
  keys: { remoteId: '42' },
  // The server sends every attribute; the POST had no transcription.
  attributes: {
    audioUrl: 'https://s3/x.ogg',
    offlineId: KEY,
    transcription: null,
  },
  relationships: { lastModifiedByUser: rel('user', 'me') },
};

const transformOf = (record: InitializedRecord): RecordTransform => ({
  id: `t-${record.id}`,
  operations: [{ op: 'updateRecord', record }],
  options: undefined,
});

async function pull(memory: MemorySource, records: InitializedRecord[]) {
  // The deserializer has put the new server ids in the keyMap.
  records.forEach((r) => memory.keyMap?.pushRecord(r));
  axiosGetMock.mockResolvedValue({
    data: {
      attributes: {
        startnext: -1,
        changes: records.map((r) => ({
          type: r.type,
          ids: [Number(r.keys?.remoteId)],
        })),
        deleted: [],
      },
    },
  });
  const query = jest.fn();
  records.forEach((r) =>
    query.mockResolvedValueOnce({ transforms: [transformOf(r)] })
  );
  const result = await processDataChanges({
    token: 't',
    api: '/api/datachanges',
    params: undefined,
    started: 0,
    coordinator: {
      getSource: (name: string) => {
        if (name === 'memory') return memory;
        if (name === 'backup') return { sync: async () => undefined };
        if (name === 'datachanges') return { query };
        return undefined;
      },
    } as never,
    user: 'me',
    errorReporter: {},
    setLanguage: jest.fn() as never,
    setDataChangeCount: jest.fn(),
  });
  if (result !== -1) {
    const logged = (logError as jest.Mock).mock.calls
      .map((call) => String(call[2]?.message ?? call[2]))
      .join('\n');
    throw new Error(`datachanges returned ${result}: ${logged}`);
  }
}

const memoryWithKeys = () =>
  new MemorySource({ schema, keyMap: new RecordKeyMap() });

const heldEdit = {
  op: 'replaceAttribute',
  record: { type: 'mediafile', id: KEY },
  attribute: 'transcription',
  value: 'offline words',
} as RecordOperation;

const heldLink = {
  op: 'replaceRelatedRecord',
  record: { type: 'sectionresource', id: 'sr-1' },
  relationship: 'mediafile',
  relatedRecord: { type: 'mediafile', id: KEY },
} as RecordOperation;

describe('processDataChanges: held edits to an adopted take', () => {
  beforeEach(() => (logError as jest.Mock).mockClear());

  it('keeps the offline transcription and sends it', async () => {
    await holdUploadPendingOps(KEY, [heldEdit, heldLink]);
    const memory = memoryWithKeys();
    await seed(memory);
    const sent: RecordOperation[] = [];
    memory.on('beforeUpdate', (t: { operations: RecordOperation[] }) => {
      sent.push(...t.operations);
    });

    await pull(memory, [serverTake]);

    const take = findRecord(memory, 'mediafile', KEY);
    expect(take?.keys?.remoteId).toBe('42');
    expect(take?.attributes?.transcription).toBe('offline words');
    expect(
      related(findRecord(memory, 'sectionresource', 'sr-1'), 'mediafile')
    ).toBe(KEY);
    expect(sent).toEqual([heldEdit, heldLink]);
  });
});
