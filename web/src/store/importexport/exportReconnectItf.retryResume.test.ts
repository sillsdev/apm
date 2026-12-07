/**
 * @jest-environment node
 */
// Node environment: fake-indexeddb keeps Node's native Blob through its
// structured clone, and Node provides crypto.subtle for part digests.
import 'fake-indexeddb/auto';

jest.mock('../../auth/bugsnagClient', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../utils/logErrorService', () => ({
  __esModule: true,
  default: jest.fn(),
  logError: jest.fn(),
  Severity: { info: 0, error: 1, retry: 2 },
}));
// Desktop path helpers read window.api at load; this suite has no window.
jest.mock('../../utils/dataPath', () => ({
  PathType: { MEDIA: 'media' },
  dataPath: async (rel: string) => rel,
}));
// The desktop snapshot export, never used on web; its imports need a window.
jest.mock('./itfSyncExport', () => ({ exportItfSync: jest.fn() }));

import type Memory from '@orbit/memory';
import type JSONAPISource from '@orbit/jsonapi';
import { Settings } from 'luxon';
import {
  clearLocalMediaDb,
  localTake,
  queue,
  setup,
  SOURCE_DATE,
} from '../../test-helpers/queueItfFixtures';
import { fakeS3, putCallsFor } from '../../test-helpers/fakeMultipartS3';
import { putLocalMediaBlob } from '../../utils/localMediaBlobStore';
import { exportReconnectItf } from './exportReconnectItf';
import { uploadMultipart } from './multipartUpload';
import { ITF_UPLOAD_DB_NAME, closeUploadStateDb } from './resumableUploadStore';
import {
  ITF_ARCHIVE_DB_NAME,
  closeQueueItfArchiveDb,
} from './queueItfArchiveStore';
import { markItfImported } from '../../utils/needItfSync';

/**
 * Catch-up Retry (TT-7913, TT-7910): the reconnect runner exports the backlog
 * again on each try. When the backlog has not changed, a retry must resume
 * the multipart upload the last try left, not start a new one.
 */
const MB = 1024 * 1024;
const T0 = Date.UTC(2026, 10, 1, 12, 0, 0);

/** Audio that does not compress, so the ITF spans three 8 MB parts. */
const noise = (size: number) => {
  const bytes = new Uint8Array(size);
  let x = 12345;
  for (let i = 0; i < size; i++) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    bytes[i] = x >>> 24;
  }
  return bytes;
};

// markItfImported clears its flags in localStorage; Node has none.
const flags = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => flags.get(k) ?? null,
    setItem: (k: string, v: string) => flags.set(k, String(v)),
    removeItem: (k: string) => flags.delete(k),
  },
});

let clock = T0;
let memory: Memory;

/** What the runner's exportItf does on web. */
const exportBacklog = async () => {
  const itf = await exportReconnectItf({
    remote: queue() as unknown as JSONAPISource,
    memory,
    backup: undefined,
    getOfflineProject: () => {
      throw new Error('not used on web');
    },
    errorReporter: {} as never,
    sourceDate: SOURCE_DATE,
  });
  if (!itf) throw new Error('expected a catch-up ITF');
  return itf;
};

/** The multipart half of the runner's uploadItf (uploadItfSync). */
const uploadBacklog = (
  s3: ReturnType<typeof fakeS3>,
  itf: Awaited<ReturnType<typeof exportBacklog>>
) =>
  uploadMultipart({
    file: new Blob([new Uint8Array(itf.buffer)]),
    filename: itf.fileName,
    api: s3.api,
    resumable: true,
    errorReporter: 'test',
    now: () => clock,
    sleep: async () => undefined,
  });

beforeEach(async () => {
  clock = T0;
  Settings.now = () => clock;
  memory = await setup([localTake('take-key', 'take.webm')]);
  await putLocalMediaBlob({
    clientTempId: 'take-key',
    projectId: 'p1',
    status: 'uploadPending',
    blob: new Blob([noise(20 * MB)], { type: 'audio/webm' }),
  });
});

const deleteDb = (name: string) =>
  new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });

/** The app closes: open connections go, what IndexedDB holds stays. */
const restart = async () => {
  await closeUploadStateDb();
  await closeQueueItfArchiveDb();
};

afterEach(async () => {
  Settings.now = () => Date.now();
  await clearLocalMediaDb();
  await restart();
  await deleteDb(ITF_UPLOAD_DB_NAME);
  await deleteDb(ITF_ARCHIVE_DB_NAME);
});

/** First try: the connection drops after parts 1 and 2 reach S3. */
const dropAfterTwoParts = async (s3: ReturnType<typeof fakeS3>) => {
  s3.down.add(3);
  await expect(uploadBacklog(s3, await exportBacklog())).rejects.toThrow();
  const [left] = [...s3.uploads.values()];
  expect([...left.parts.keys()].sort()).toEqual([1, 2]);
  s3.down.clear();
  s3.api.putPart.mockClear();
};

describe('catch-up Retry with an unchanged backlog', () => {
  it('resumes the upload the last try left instead of starting over', async () => {
    const s3 = fakeS3();
    await dropAfterTwoParts(s3);

    // The user presses Retry a minute later; nothing changed meanwhile.
    clock = T0 + 60 * 1000;
    await uploadBacklog(s3, await exportBacklog());

    expect(s3.api.abort).not.toHaveBeenCalled();
    expect(s3.api.initiate).toHaveBeenCalledTimes(1);
    expect(putCallsFor(s3.api)).toEqual([3]);
  }, 60000);

  it('resumes after the app restarts', async () => {
    const s3 = fakeS3();
    await dropAfterTwoParts(s3);

    await restart();
    clock = T0 + 60 * 60 * 1000;
    await uploadBacklog(s3, await exportBacklog());

    expect(s3.api.abort).not.toHaveBeenCalled();
    expect(s3.api.initiate).toHaveBeenCalledTimes(1);
    expect(putCallsFor(s3.api)).toEqual([3]);
  }, 60000);
});

describe('catch-up archive after the backlog changes', () => {
  it('builds a new archive when a take is recorded again', async () => {
    const first = await exportBacklog();

    // A retried Save keeps the blob key but brings new audio.
    await putLocalMediaBlob({
      clientTempId: 'take-key',
      projectId: 'p1',
      status: 'uploadPending',
      blob: new Blob([noise(20 * MB).reverse()], { type: 'audio/webm' }),
    });
    clock = T0 + 60 * 1000;
    const second = await exportBacklog();

    expect(second.fileName).not.toBe(first.fileName);
  }, 60000);

  it('builds a new archive once the last one was imported', async () => {
    const first = await exportBacklog();
    await markItfImported(undefined, first);

    clock = T0 + 60 * 1000;
    const second = await exportBacklog();

    expect(second.fileName).not.toBe(first.fileName);
  }, 60000);
});
