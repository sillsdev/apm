/**
 * @jest-environment node
 */
// Node environment: fake-indexeddb structured-clones values, and Node's native
// Blob survives that clone where jsdom's Blob does not.
import 'fake-indexeddb/auto';

jest.mock('../auth/bugsnagClient', () => ({ __esModule: true, default: {} }));
jest.mock('./logErrorService', () => ({
  logError: jest.fn(),
  Severity: { info: 0, error: 1, retry: 2 },
}));

import {
  LOCAL_MEDIA_DB_NAME,
  closeLocalMediaDb,
  getLocalMediaBlob,
  listLocalMediaBlobsByProject,
  putLocalMediaBlob,
} from './localMediaBlobStore';
import {
  discardUploadPendingLocalMedia,
  estimateCloudBackedLocalMediaBytes,
  evictCloudBackedLocalMedia,
  evictCloudBackedLocalMediaExcept,
} from './evictLocalMediaBlobs';

const audio = (text = 'abc') => new Blob([text], { type: 'audio/webm' });

const deleteDb = () =>
  new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(LOCAL_MEDIA_DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });

afterEach(async () => {
  await closeLocalMediaDb();
  await deleteDb();
});

const seedProject = async (projectId: string) => {
  await putLocalMediaBlob({
    mediafileId: `${projectId}-cloud-1`,
    projectId,
    status: 'cloudBacked',
    blob: audio(`${projectId}-cloud`),
  });
  await putLocalMediaBlob({
    clientTempId: `${projectId}-pending-1`,
    projectId,
    status: 'uploadPending',
    blob: audio(`${projectId}-pending`),
  });
};

describe('evictCloudBackedLocalMedia', () => {
  it('deletes cloudBacked for project A and keeps uploadPending for A', async () => {
    await seedProject('A');

    const deleted = await evictCloudBackedLocalMedia('A');

    expect(deleted).toBe(1);
    expect(await getLocalMediaBlob('A-cloud-1')).toBeUndefined();
    expect(await getLocalMediaBlob('A-pending-1')).toBeDefined();
    expect(
      await listLocalMediaBlobsByProject('A', 'uploadPending')
    ).toHaveLength(1);
    expect(await listLocalMediaBlobsByProject('A', 'cloudBacked')).toEqual([]);
  });

  it('leaves project B blobs untouched when evicting A', async () => {
    await seedProject('A');
    await seedProject('B');

    await evictCloudBackedLocalMedia('A');

    expect(await getLocalMediaBlob('B-cloud-1')).toBeDefined();
    expect(await getLocalMediaBlob('B-pending-1')).toBeDefined();
    expect(await listLocalMediaBlobsByProject('B')).toHaveLength(2);
  });

  it('returns 0 when the project has no blobs', async () => {
    expect(await evictCloudBackedLocalMedia('empty')).toBe(0);
  });

  it('returns 0 for an empty project id', async () => {
    await seedProject('A');
    expect(await evictCloudBackedLocalMedia('')).toBe(0);
    expect(await listLocalMediaBlobsByProject('A')).toHaveLength(2);
  });
});

describe('evictCloudBackedLocalMediaExcept', () => {
  it("evicts every other project's cloudBacked and keeps the open one's", async () => {
    await seedProject('prev');
    await seedProject('older');
    await seedProject('open');

    const deleted = await evictCloudBackedLocalMediaExcept('open');

    expect(deleted).toBe(2);
    expect(await getLocalMediaBlob('prev-cloud-1')).toBeUndefined();
    expect(await getLocalMediaBlob('older-cloud-1')).toBeUndefined();
    expect(await getLocalMediaBlob('open-cloud-1')).toBeDefined();
  });

  it("keeps every project's uploadPending", async () => {
    await seedProject('prev');
    await seedProject('open');

    await evictCloudBackedLocalMediaExcept('open');

    expect(await getLocalMediaBlob('prev-pending-1')).toBeDefined();
    expect(await getLocalMediaBlob('open-pending-1')).toBeDefined();
  });

  it('evicts nothing for an empty open project id', async () => {
    await seedProject('A');

    expect(await evictCloudBackedLocalMediaExcept('')).toBe(0);
    expect(await listLocalMediaBlobsByProject('A')).toHaveLength(2);
  });

  it('returns 0 when the device has no other project', async () => {
    await seedProject('open');
    expect(await evictCloudBackedLocalMediaExcept('open')).toBe(0);
  });
});

describe('a cloudBacked row with no mediafile id', () => {
  // TT-7904 risk #8: a take the server rejected inside a catch-up is marked
  // Cloud-backed without a server row; it may be the only copy.
  const seedUnproven = (projectId: string) =>
    putLocalMediaBlob({
      clientTempId: `${projectId}-unproven`,
      projectId,
      status: 'cloudBacked',
      blob: audio('only-copy'),
    });

  it('is kept by project-switch eviction', async () => {
    await seedUnproven('prev');

    expect(await evictCloudBackedLocalMediaExcept('open')).toBe(0);
    expect(await getLocalMediaBlob('prev-unproven')).toBeDefined();
  });

  it('is kept by evictCloudBackedLocalMedia and not counted as reclaimable', async () => {
    await seedUnproven('A');

    expect(await evictCloudBackedLocalMedia('A')).toBe(0);
    expect(await getLocalMediaBlob('A-unproven')).toBeDefined();
    expect(await estimateCloudBackedLocalMediaBytes('A')).toBe(0);
  });
});

describe('estimateCloudBackedLocalMediaBytes', () => {
  it('sums cloudBacked sizes and ignores uploadPending', async () => {
    await putLocalMediaBlob({
      mediafileId: 'c1',
      projectId: 'p1',
      status: 'cloudBacked',
      blob: audio('12345'),
    });
    await putLocalMediaBlob({
      mediafileId: 'c2',
      projectId: 'p1',
      status: 'cloudBacked',
      blob: audio('ab'),
    });
    await putLocalMediaBlob({
      clientTempId: 'u1',
      projectId: 'p1',
      status: 'uploadPending',
      blob: audio('ignored-pending'),
    });

    expect(await estimateCloudBackedLocalMediaBytes('p1')).toBe(5 + 2);
  });

  it('returns 0 when there are no cloudBacked blobs', async () => {
    expect(await estimateCloudBackedLocalMediaBytes('none')).toBe(0);
  });
});

describe('discardUploadPendingLocalMedia', () => {
  it('deletes uploadPending only when called explicitly', async () => {
    await seedProject('A');

    const deleted = await discardUploadPendingLocalMedia('A');

    expect(deleted).toBe(1);
    expect(await getLocalMediaBlob('A-pending-1')).toBeUndefined();
    expect(await getLocalMediaBlob('A-cloud-1')).toBeDefined();
  });

  it('is not used by free-space or project-switch eviction', async () => {
    await seedProject('A');

    await evictCloudBackedLocalMedia('A');
    await evictCloudBackedLocalMediaExcept('B');

    expect(await getLocalMediaBlob('A-pending-1')).toBeDefined();
  });
});
