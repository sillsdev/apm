/**
 * @jest-environment node
 */
// Node environment: fake-indexeddb structured-clones values, and Node's native
// Blob survives that clone where jsdom's Blob does not.
import 'fake-indexeddb/auto';

jest.mock('../../auth/bugsnagClient', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../utils/logErrorService', () => ({
  logError: jest.fn(),
  Severity: { info: 0, error: 1, retry: 2 },
}));
const mockQueueKeptRowDelete = jest.fn();
jest.mock('./keptCloudRows', () => ({
  ...jest.requireActual<typeof import('./keptCloudRows')>('./keptCloudRows'),
  queueKeptRowDelete: (id: string) => mockQueueKeptRowDelete(id),
}));
// pendingMediaUploads pulls evictMediaCache → dataPath → window; keep node env.
jest.mock('../../utils/evictMediaCache', () => ({
  evictMediaCache: jest.fn(),
}));

import { UploadType } from '../../components/UploadType';
import {
  LOCAL_MEDIA_DB_NAME,
  closeLocalMediaDb,
  putLocalMediaBlob,
} from '../../utils/localMediaBlobStore';
import type { PendingUploadMediaRecord } from './pendingMediaUploads';
import {
  discardUploadPendingBlob,
  listUploadPendingEntries,
  markUploadPendingAudioSent,
  recordUploadPendingFailure,
  saveUploadPendingBlob,
  settleUploadPending,
  uploadPendingAudioSentTo,
  type UploadPendingRequest,
} from './uploadPendingBlobs';

const record = {
  planId: 'plan1',
  passageId: 'pass1',
  artifactTypeId: '',
  originalFile: 'take.webm',
  contentType: 'audio/webm',
  versionNumber: 1,
  userId: 'u1',
} as PendingUploadMediaRecord;

const request = (): UploadPendingRequest => ({
  uploadType: UploadType.Media,
  record,
});

const file = () => new File(['audio'], 'take.webm', { type: 'audio/webm' });

const save = (key: string) =>
  saveUploadPendingBlob({
    key,
    projectId: 'proj1',
    file: file(),
    request: request(),
  });

const deleteDb = () =>
  new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(LOCAL_MEDIA_DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });

afterEach(async () => {
  await closeLocalMediaDb();
  await deleteDb();
  jest.clearAllMocks();
});

describe('audio sent (TT-7904)', () => {
  it('a finished PUT notes the row the audio reached', async () => {
    await save('k1');

    await markUploadPendingAudioSent('k1', '42');

    expect(await uploadPendingAudioSentTo('k1')).toBe('42');
  });

  it('a later attempt saving the blob again keeps the note', async () => {
    // Each attempt re-saves the blob before its POST; that POST gets the same
    // row back (same offline id), so its PUT must be skipped.
    await save('k1');
    await markUploadPendingAudioSent('k1', '42');

    await save('k1');

    expect(await uploadPendingAudioSentTo('k1')).toBe('42');
    const [entry] = await listUploadPendingEntries('proj1');
    expect(entry.request.audioSentTo).toBe('42');
  });

  it('noting the audio clears the kept cloud row, so discard deletes nothing', async () => {
    await save('k1');
    await recordUploadPendingFailure('k1', '42');

    await markUploadPendingAudioSent('k1', '42');
    await discardUploadPendingBlob('k1');

    expect(mockQueueKeptRowDelete).not.toHaveBeenCalled();
  });

  it('has no note for a fresh take', async () => {
    await save('k1');

    expect(await uploadPendingAudioSentTo('k1')).toBeUndefined();
  });

  it('has no note once the take is Cloud-backed', async () => {
    await save('k1');
    await markUploadPendingAudioSent('k1', '42');
    await settleUploadPending({
      key: 'k1',
      mediafileId: '42',
      projectId: 'proj1',
      identity: record,
    });

    expect(await uploadPendingAudioSentTo('k1')).toBeUndefined();
  });

  it('ignores a stored note that is not a server id', async () => {
    await putLocalMediaBlob({
      clientTempId: 'k1',
      projectId: 'proj1',
      status: 'uploadPending',
      blob: file(),
      uploadRequest: { ...request(), audioSentTo: 'bogus' },
    });

    expect(await uploadPendingAudioSentTo('k1')).toBeUndefined();
  });
});
