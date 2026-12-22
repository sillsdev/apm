/**
 * @jest-environment node
 */
// In one tab, the data-changes pull (adopting the take's server row) and the
// drain (completePendingUploadRetry) can both replay a take's held changes.
// The replay reads, sends, then clears, so two at once must not both send.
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
import type { PendingUploadMediaRecord } from './pendingMediaUploads';
import { saveUploadPendingBlob } from './uploadPendingBlobs';
import {
  holdUploadPendingOps,
  replayUploadPendingHeldOps,
  uploadPendingHeldOps,
} from './uploadPendingHeldOps';

const schema = new RecordSchema({
  models: {
    mediafile: {
      keys: { remoteId: {} },
      attributes: { audioUrl: { type: 'string' } },
    },
    sectionresource: {
      keys: { remoteId: {} },
      relationships: { mediafile: { kind: 'hasOne', type: 'mediafile' } },
    },
  },
});

const KEY = 'upk-1';

const records: InitializedRecord[] = [
  {
    type: 'mediafile',
    id: KEY,
    keys: { remoteId: '42' },
    attributes: { audioUrl: 'https://s3/x.ogg' },
  },
  { type: 'sectionresource', id: 's1', keys: { remoteId: '7' } },
];

const heldLink = {
  op: 'replaceRelatedRecord',
  record: { type: 'sectionresource', id: 's1' },
  relationship: 'mediafile',
  relatedRecord: { type: 'mediafile', id: KEY },
} as RecordOperation;

const setup = async () => {
  const keyMap = new RecordKeyMap();
  const memory = new Memory({ schema, keyMap });
  for (const r of records) keyMap.pushRecord(r);
  await memory.sync((t) => records.map((r) => t.addRecord(r)));
  // What the coordinator's remote-update strategy would send.
  const sent: RecordOperation[] = [];
  memory.on('beforeUpdate', (t: { operations: RecordOperation[] }) => {
    sent.push(...t.operations);
  });
  return { memory, sent };
};

describe('replayUploadPendingHeldOps', () => {
  beforeEach(async () => {
    await closeLocalMediaDb();
    indexedDB.deleteDatabase(LOCAL_MEDIA_DB_NAME);
    await saveUploadPendingBlob({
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
    await holdUploadPendingOps(KEY, [heldLink]);
  });

  it('sends held changes once when two replays of a take overlap', async () => {
    const { memory, sent } = await setup();

    await Promise.all([
      replayUploadPendingHeldOps(memory, KEY, KEY),
      replayUploadPendingHeldOps(memory, KEY, KEY),
    ]);

    expect(sent).toEqual([heldLink]);
    expect(await uploadPendingHeldOps(KEY)).toEqual([]);
  });

  it('replays again after a failed replay', async () => {
    const { memory, sent } = await setup();
    const update = jest
      .spyOn(memory, 'update')
      .mockRejectedValueOnce(new Error('offline'));

    await expect(replayUploadPendingHeldOps(memory, KEY, KEY)).rejects.toThrow(
      'offline'
    );
    update.mockRestore();
    await replayUploadPendingHeldOps(memory, KEY, KEY);

    expect(sent).toEqual([heldLink]);
  });
});
