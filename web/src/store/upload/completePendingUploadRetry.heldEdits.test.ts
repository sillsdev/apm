/**
 * @jest-environment node
 */
/**
 * @jest-environment node
 */
// Offline edits to a take, and links to it from other records, are held on
// its Upload Pending row while the take is local-only (splitLocalOnlyOps).
// When the drain's take reaches the server, they are replayed onto the
// server row and sent, so the local copy's removal loses none of them.
import 'fake-indexeddb/auto';

jest.mock('../../auth/bugsnagClient', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../utils/logErrorService', () => ({
  logError: jest.fn(),
  Severity: { info: 0, error: 1, retry: 2 },
}));
jest.mock('../../utils/evictMediaCache', () => ({
  evictMediaCache: jest.fn(),
}));
// No restore metadata here; its module needs a browser window.
jest.mock('./restoreAfterPendingUpload', () => ({
  restoreAfterPendingUpload: jest.fn(),
}));
const mockPullTableList = jest.fn();
jest.mock('../../crud/pullTableList', () => ({
  pullTableList: (...args: unknown[]) => mockPullTableList(...args),
}));

import Memory from '@orbit/memory';
import {
  RecordKeyMap,
  RecordSchema,
  type InitializedRecord,
  type RecordOperation,
} from '@orbit/records';
import { UploadType } from '../../components/UploadType';
import {
  LOCAL_MEDIA_DB_NAME,
  closeLocalMediaDb,
} from '../../utils/localMediaBlobStore';
import { completePendingUploadRetry } from './completePendingUploadRetry';
import type { PendingUploadMediaRecord } from './pendingMediaUploads';
import { saveUploadPendingBlob } from './uploadPendingBlobs';
import { holdUploadPendingOps } from './uploadPendingHeldOps';

const schema = new RecordSchema({
  models: {
    mediafile: {
      keys: { remoteId: {} },
      attributes: {
        audioUrl: { type: 'string' },
        offlineId: { type: 'string' },
        transcription: { type: 'string' },
      },
    },
    sectionresource: {
      keys: { remoteId: {} },
      relationships: { mediafile: { kind: 'hasOne', type: 'mediafile' } },
    },
  },
});

const KEY = 'upk-1';

const localOnlyTake = (): InitializedRecord => ({
  type: 'mediafile',
  id: KEY,
  attributes: {
    audioUrl: `local-media:${KEY}`,
    transcription: 'offline words',
  },
});

const sectionResource = (): InitializedRecord => ({
  type: 'sectionresource',
  id: 's1',
  keys: { remoteId: '7' },
  relationships: { mediafile: { data: { type: 'mediafile', id: KEY } } },
});

const heldEdit = {
  op: 'replaceAttribute',
  record: { type: 'mediafile', id: KEY },
  attribute: 'transcription',
  value: 'offline words',
} as RecordOperation;

const heldLink = {
  op: 'replaceRelatedRecord',
  record: { type: 'sectionresource', id: 's1' },
  relationship: 'mediafile',
  relatedRecord: { type: 'mediafile', id: KEY },
} as RecordOperation;

const saveTake = () =>
  saveUploadPendingBlob({
    key: KEY,
    projectId: 'proj1',
    file: new File(['a'], 'take.webm', { type: 'audio/webm' }),
    request: {
      uploadType: UploadType.Media,
      record: {
        planId: 'plan1',
        originalFile: 'take.webm',
        contentType: 'audio/webm',
      } as unknown as PendingUploadMediaRecord,
    },
  });

const setup = async () => {
  const keyMap = new RecordKeyMap();
  const memory = new Memory({ schema, keyMap });
  const records = [localOnlyTake(), sectionResource()];
  for (const r of records) keyMap.pushRecord(r);
  await memory.sync((t) => records.map((r) => t.addRecord(r)));
  const backup = { sync: jest.fn().mockResolvedValue(undefined) };
  // The server row the drain's POST made, from the take as it was recorded.
  mockPullTableList.mockImplementation(async () => {
    const rec: InitializedRecord = {
      type: 'mediafile',
      id: 'server-guid',
      keys: { remoteId: '42' },
      attributes: { audioUrl: 'https://s3/x.ogg', offlineId: KEY },
    };
    keyMap.pushRecord(rec);
    await memory.sync((t) => t.updateRecord(rec));
  });
  // What the coordinator's remote-update strategy would send.
  const sent: RecordOperation[] = [];
  memory.on('beforeUpdate', (t: { operations: RecordOperation[] }) => {
    sent.push(...t.operations);
  });
  return { memory, backup, sent };
};

const complete = (memory: Memory, backup: { sync: jest.Mock }) =>
  completePendingUploadRetry({
    stringId: '42',
    memory,
    remote: {} as never,
    backup: backup as never,
    reporter: {},
    user: 'user-1',
  });

describe('completePendingUploadRetry held offline edits', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await closeLocalMediaDb();
    indexedDB.deleteDatabase(LOCAL_MEDIA_DB_NAME);
    await saveTake();
  });

  it('keeps an offline transcription on the server row', async () => {
    await holdUploadPendingOps(KEY, [heldEdit]);
    const { memory, backup } = await setup();

    await complete(memory, backup);

    const row = memory.cache.getRecordSync({
      type: 'mediafile',
      id: 'server-guid',
    });
    expect(row?.attributes?.transcription).toBe('offline words');
  });

  it('sends a section resource link to the take, pointed at the server row', async () => {
    await holdUploadPendingOps(KEY, [heldLink]);
    const { memory, backup, sent } = await setup();

    await complete(memory, backup);

    const toServerRow = {
      ...heldLink,
      relatedRecord: { type: 'mediafile', id: 'server-guid' },
    };
    expect(sent).toEqual([toServerRow]);
    const secRes = memory.cache.getRecordSync({
      type: 'sectionresource',
      id: 's1',
    });
    expect(secRes?.relationships?.mediafile?.data).toEqual({
      type: 'mediafile',
      id: 'server-guid',
    });
  });

  it('replays held changes only once', async () => {
    await holdUploadPendingOps(KEY, [heldEdit]);
    const { memory, backup, sent } = await setup();

    await complete(memory, backup);
    await complete(memory, backup);

    expect(sent).toHaveLength(1);
  });
});
