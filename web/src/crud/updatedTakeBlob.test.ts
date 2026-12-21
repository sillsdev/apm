/**
 * @jest-environment node
 */
// Node environment: fake-indexeddb structured-clones values, and Node's native
// Blob survives that clone where jsdom's Blob does not.
import 'fake-indexeddb/auto';
import type Memory from '@orbit/memory';

jest.mock('../auth/bugsnagClient', () => ({ __esModule: true, default: {} }));
jest.mock('../utils/logErrorService', () => ({
  logError: jest.fn(),
  Severity: { info: 0, error: 1, retry: 2 },
}));

// A take's ids: Orbit id m1, server id 7, offline id off1.
jest.mock('./localMediaBlobIds', () => ({
  localMediaBlobIds: () => ['m1', '7', 'off1'],
}));
const mockResolve = jest.fn();
jest.mock('./mediafileProject', () => ({
  resolveMediafileProject: (...args: unknown[]) => mockResolve(...args),
}));

import {
  LOCAL_MEDIA_DB_NAME,
  closeLocalMediaDb,
  getLocalMediaBlob,
  listLocalMediaBlobsByProject,
  putLocalMediaBlob,
} from '../utils/localMediaBlobStore';
import * as store from '../utils/localMediaBlobStore';
import { isTakeUploadPending, storeUpdatedTake } from './updatedTakeBlob';

const memory = {} as Memory;
const oldAudio = () => new Blob(['old 30 seconds'], { type: 'audio/ogg' });
const newAudio = () => new Blob(['new 15'], { type: 'audio/ogg' });

const deleteDb = () =>
  new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(LOCAL_MEDIA_DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });

const bytes = async (id: string) => (await getLocalMediaBlob(id))?.blob.text();

describe('updatedTakeBlob', () => {
  beforeEach(() => {
    mockResolve.mockReturnValue({ mediafileId: 'm1', projectId: 'proj1' });
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await closeLocalMediaDb();
    await deleteDb();
  });

  describe('isTakeUploadPending', () => {
    // A failed PUT keeps the server row (TT-7907); a pull brings it into
    // memory while the blob, under its offline id, still waits to upload.
    it('is true for a take waiting to upload under its offline id', async () => {
      await putLocalMediaBlob({
        clientTempId: 'off1',
        projectId: 'proj1',
        status: 'uploadPending',
        blob: oldAudio(),
      });

      await expect(isTakeUploadPending(memory, 'm1')).resolves.toBe(true);
    });

    it('is false for a Cloud-backed copy', async () => {
      await putLocalMediaBlob({
        mediafileId: 'm1',
        projectId: 'proj1',
        status: 'cloudBacked',
        blob: oldAudio(),
      });

      await expect(isTakeUploadPending(memory, 'm1')).resolves.toBe(false);
    });

    it('is false when the device has no copy', async () => {
      await expect(isTakeUploadPending(memory, 'm1')).resolves.toBe(false);
    });

    // Wrong audio on the server is worse than an extra version.
    it('is true when the store cannot be read', async () => {
      jest
        .spyOn(store, 'getLocalMediaBlob')
        .mockRejectedValueOnce(new Error('no db'));

      await expect(isTakeUploadPending(memory, 'm1')).resolves.toBe(true);
    });
  });

  describe('storeUpdatedTake', () => {
    it('replaces the audio of the Cloud-backed copy', async () => {
      await putLocalMediaBlob({
        mediafileId: 'm1',
        projectId: 'proj1',
        status: 'cloudBacked',
        blob: oldAudio(),
      });

      await storeUpdatedTake(memory, 'm1', newAudio(), 'proj1');

      await expect(bytes('m1')).resolves.toBe('new 15');
      const row = await getLocalMediaBlob('m1');
      expect(row?.status).toBe('cloudBacked');
      expect(row?.size).toBe(newAudio().size);
      expect(await listLocalMediaBlobsByProject('proj1')).toHaveLength(1);
    });

    it('replaces a copy still under the key it was saved with', async () => {
      await putLocalMediaBlob({
        clientTempId: 'off1',
        projectId: 'proj1',
        status: 'cloudBacked',
        blob: oldAudio(),
      });

      await storeUpdatedTake(memory, 'm1', newAudio(), 'proj1');

      await expect(bytes('off1')).resolves.toBe('new 15');
      expect(await listLocalMediaBlobsByProject('proj1')).toHaveLength(1);
    });

    it('keeps a copy of a take in the open project that had none', async () => {
      await storeUpdatedTake(memory, 'm1', newAudio(), 'proj1');

      await expect(bytes('m1')).resolves.toBe('new 15');
      expect((await getLocalMediaBlob('m1'))?.status).toBe('cloudBacked');
    });

    // Web keeps Local Media Blobs for the open project only (ADR 0017).
    it('keeps none for a take of another project', async () => {
      await storeUpdatedTake(memory, 'm1', newAudio(), 'proj2');

      await expect(getLocalMediaBlob('m1')).resolves.toBeUndefined();
    });

    it('leaves a copy waiting to upload alone', async () => {
      await putLocalMediaBlob({
        clientTempId: 'off1',
        projectId: 'proj1',
        status: 'uploadPending',
        blob: oldAudio(),
      });

      await storeUpdatedTake(memory, 'm1', newAudio(), 'proj1');

      await expect(bytes('off1')).resolves.toBe('old 30 seconds');
      expect((await getLocalMediaBlob('off1'))?.status).toBe('uploadPending');
    });

    // Playback then downloads the new audio instead of playing the old.
    it('removes the old copy when the new audio cannot be written', async () => {
      await putLocalMediaBlob({
        mediafileId: 'm1',
        projectId: 'proj1',
        status: 'cloudBacked',
        blob: oldAudio(),
      });
      jest
        .spyOn(store, 'putLocalMediaBlob')
        .mockRejectedValueOnce(new Error('quota'));

      await expect(
        storeUpdatedTake(memory, 'm1', newAudio(), 'proj1')
      ).rejects.toThrow('quota');

      await expect(getLocalMediaBlob('m1')).resolves.toBeUndefined();
    });
  });
});
