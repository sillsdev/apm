/**
 * @jest-environment node
 */
// TT-7913 (Q9): takes that went inside a catch-up ITF are marked Cloud-backed
// through the same settle path as a drained upload, once the import is done.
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

import { UploadType } from '../../components/UploadType';
import {
  LOCAL_MEDIA_DB_NAME,
  closeLocalMediaDb,
  getLocalMediaBlob,
  putLocalMediaBlob,
} from '../../utils/localMediaBlobStore';
import type { PendingUploadMediaRecord } from './pendingMediaUploads';
import {
  listUploadPendingEntries,
  saveUploadPendingBlob,
  settleUploadPendingFromItf,
} from './uploadPendingBlobs';

const save = (key: string, originalFile: string) =>
  saveUploadPendingBlob({
    key,
    projectId: 'proj1',
    file: new File([key], originalFile, { type: 'audio/webm' }),
    request: {
      uploadType: UploadType.Media,
      record: {
        planId: 'plan1',
        passageId: 'pass1',
        artifactTypeId: '',
        originalFile,
        contentType: 'audio/webm',
      } as PendingUploadMediaRecord,
    },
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

describe('settleUploadPendingFromItf (TT-7913)', () => {
  it('marks the takes the ITF carried Cloud-backed under their server ids', async () => {
    await save('k1', 'a.webm');
    await save('k2', 'b.webm');
    await save('left', 'c.webm');

    await settleUploadPendingFromItf(['k1', 'k2'], (key) =>
      key === 'k1' ? '41' : undefined
    );

    expect((await listUploadPendingEntries('proj1')).map((e) => e.key)).toEqual(
      ['left']
    );
    expect(await getLocalMediaBlob('41')).toMatchObject({
      status: 'cloudBacked',
      clientTempId: 'k1',
    });
    // Not pulled yet: settled under its key, re-keyed by a later settle.
    expect(await getLocalMediaBlob('k2')).toMatchObject({
      status: 'cloudBacked',
    });
  });

  it('keeps every take the ITF carried, though they share a recording identity', async () => {
    // Two takes of one passage the ITF sent as rows of their own, and an
    // earlier attempt of the same upload (same size) that it did not carry.
    await save('k1', 'same.webm');
    await save('k2', 'same.webm');
    await save('k0', 'same.webm');

    await settleUploadPendingFromItf(['k1', 'k2'], () => undefined);

    expect(await getLocalMediaBlob('k1')).toMatchObject({
      status: 'cloudBacked',
    });
    expect(await getLocalMediaBlob('k2')).toMatchObject({
      status: 'cloudBacked',
    });
    // The drain would otherwise upload it again.
    expect(await getLocalMediaBlob('k0')).toBeUndefined();
  });

  it('skips a key that is gone or already Cloud-backed', async () => {
    await putLocalMediaBlob({
      mediafileId: '50',
      projectId: 'proj1',
      status: 'cloudBacked',
      blob: new Blob(['x']),
      contentType: 'audio/webm',
    });
    await expect(
      settleUploadPendingFromItf(['missing', '50'], () => '99')
    ).resolves.toBeUndefined();
    expect(await getLocalMediaBlob('50')).toMatchObject({
      mediafileId: '50',
    });
  });

  it('does nothing for an ITF with no takes', async () => {
    await save('k1', 'a.webm');
    await settleUploadPendingFromItf([], () => '1');
    expect(await listUploadPendingEntries('proj1')).toHaveLength(1);
  });
});
