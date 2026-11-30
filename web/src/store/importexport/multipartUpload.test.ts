/**
 * @jest-environment node
 */
// Node environment: fake-indexeddb structured-clones values, Node's native
// Blob survives that clone, and Node provides crypto.subtle for part digests.
import 'fake-indexeddb/auto';

jest.mock('../../utils/logErrorService', () => ({
  logError: jest.fn(),
  Severity: { info: 0, error: 1, retry: 2 },
}));

import {
  MULTIPART_MIN_SIZE,
  PART_SIZE,
  STALE_UPLOAD_MS,
  shouldUseMultipart,
  uploadMultipart,
} from './multipartUpload';
import { MultipartHttpError, type MultipartApi } from './multipartApi';
import {
  ITF_UPLOAD_DB_NAME,
  ITF_UPLOAD_STORE,
  closeUploadStateDb,
  loadUploadStates,
} from './resumableUploadStore';

const MB = 1024 * 1024;
const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 10, 1);

/** A file whose parts hold different bytes, so a part mix-up is visible. */
const makeFile = (size: number, seed = 1, changedPart?: number) => {
  const bytes = new Uint8Array(size);
  for (let p = 0; p * PART_SIZE < size; p++) {
    const fill = p + 1 === changedPart ? seed + 100 + p : seed + p;
    bytes.fill(fill % 256, p * PART_SIZE, (p + 1) * PART_SIZE);
  }
  return new Blob([bytes], { type: 'application/zip' });
};

interface FakeUpload {
  key: string;
  filename: string;
  parts: Map<number, { etag: string; body: Blob }>;
}

/**
 * In-memory S3 behind the lambda's multipart endpoints. `down` holds part
 * numbers whose PUT fails like a dropped connection (status 0).
 */
const fakeS3 = () => {
  const uploads = new Map<string, FakeUpload>();
  const completed = new Map<string, Blob>();
  const down = new Set<number>();
  let nextId = 1;
  let nextEtag = 1;
  const parseUrl = (url: string) => {
    const [uploadId, part] = url.replace('https://s3/', '').split('/');
    return { uploadId, partNumber: Number(part) };
  };
  const api = {
    initiate: jest.fn(async ({ filename, parts }) => {
      const uploadId = `up-${nextId++}`;
      uploads.set(uploadId, {
        key: `imports/${filename}`,
        filename,
        parts: new Map(),
      });
      return {
        uploadId,
        key: `imports/${filename}`,
        filename,
        parts: Array.from(
          { length: parts },
          (_, i) => `https://s3/${uploadId}/${i + 1}`
        ),
      };
    }),
    partUrl: jest.fn(
      async ({ uploadId, partNumber }) => `https://s3/${uploadId}/${partNumber}`
    ),
    putPart: jest.fn(async ({ url, body }) => {
      const { uploadId, partNumber } = parseUrl(url);
      if (down.has(partNumber)) throw new MultipartHttpError('network', 0);
      const upload = uploads.get(uploadId);
      if (!upload) throw new MultipartHttpError('NoSuchUpload', 404);
      const etag = `"etag-${nextEtag++}"`;
      upload.parts.set(partNumber, { etag, body });
      return etag;
    }),
    complete: jest.fn(async ({ uploadId, parts }) => {
      const upload = uploads.get(uploadId);
      if (!upload) throw new MultipartHttpError('NoSuchUpload', 404);
      const bodies = parts.map(
        ({ partNumber, etag }: { partNumber: number; etag: string }) => {
          const part = upload.parts.get(partNumber);
          if (part?.etag !== etag)
            throw new MultipartHttpError('InvalidPart', 400);
          return part.body;
        }
      );
      uploads.delete(uploadId);
      completed.set(upload.key, new Blob(bodies));
    }),
    abort: jest.fn(async ({ uploadId }) => {
      if (!uploads.delete(uploadId))
        throw new MultipartHttpError('NoSuchUpload', 404);
    }),
  } satisfies MultipartApi;
  return { api, uploads, completed, down };
};

const putCallsFor = (api: ReturnType<typeof fakeS3>['api']) =>
  api.putPart.mock.calls
    .map(([{ url }]) => Number(url.split('/').pop()))
    .sort((a, b) => a - b);

const sameBytes = async (a: Blob, b: Blob) =>
  Buffer.from(await a.arrayBuffer()).equals(Buffer.from(await b.arrayBuffer()));

const upload = (
  s3: ReturnType<typeof fakeS3>,
  file: Blob,
  filename = 'sync.itf',
  overrides: Partial<Parameters<typeof uploadMultipart>[0]> = {}
) =>
  uploadMultipart({
    file,
    filename,
    api: s3.api,
    resumable: true,
    errorReporter: 'test',
    now: () => T0,
    sleep: async () => undefined,
    ...overrides,
  });

const rawPut = async (rows: unknown[]) => {
  await loadUploadStates('test'); // creates the database
  await closeUploadStateDb();
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(ITF_UPLOAD_DB_NAME);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(ITF_UPLOAD_STORE, 'readwrite');
    rows.forEach((row) => tx.objectStore(ITF_UPLOAD_STORE).put(row));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
};

afterEach(async () => {
  await closeUploadStateDb();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(ITF_UPLOAD_DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
});

describe('shouldUseMultipart', () => {
  it('sends files of 5 MB or more as multipart, smaller files as one PUT', () => {
    expect(MULTIPART_MIN_SIZE).toBe(5 * MB);
    expect(shouldUseMultipart(5 * MB - 1)).toBe(false);
    expect(shouldUseMultipart(5 * MB)).toBe(true);
  });
});

describe('uploadMultipart', () => {
  it('uploads a 5 MB file as one multipart part', async () => {
    const s3 = fakeS3();
    const file = makeFile(5 * MB);

    await expect(upload(s3, file)).resolves.toBe('sync.itf');

    expect(s3.api.initiate).toHaveBeenCalledWith(
      expect.objectContaining({ filename: 'sync.itf', parts: 1 })
    );
    expect(await sameBytes(s3.completed.get('imports/sync.itf')!, file)).toBe(
      true
    );
  });

  it('splits a larger file into 8 MB parts', async () => {
    const s3 = fakeS3();
    const file = makeFile(20 * MB);

    await upload(s3, file);

    expect(PART_SIZE).toBe(8 * MB);
    expect(s3.api.initiate).toHaveBeenCalledWith(
      expect.objectContaining({ parts: 3 })
    );
    const sizes = s3.api.putPart.mock.calls
      .map(([{ url, body }]) => [Number(url.split('/').pop()), body.size])
      .sort((a, b) => a[0] - b[0]);
    expect(sizes).toEqual([
      [1, 8 * MB],
      [2, 8 * MB],
      [3, 4 * MB],
    ]);
  });

  it('keeps the saved state and does not abort when the link drops after part 2', async () => {
    const s3 = fakeS3();
    s3.down.add(3);

    await expect(upload(s3, makeFile(20 * MB))).rejects.toThrow();

    expect(s3.api.abort).not.toHaveBeenCalled();
    const [saved] = await loadUploadStates('test');
    expect(saved).toMatchObject({ uploadId: 'up-1', partSize: 8 * MB });
    expect(saved.parts.map((p) => p.partNumber)).toEqual([1, 2]);
  });

  it('resumes the same ITF by uploading only the missing parts, then completes', async () => {
    const s3 = fakeS3();
    const file = makeFile(20 * MB);
    s3.down.add(3);
    await expect(upload(s3, file)).rejects.toThrow();
    s3.down.clear();
    s3.api.putPart.mockClear();

    await expect(
      upload(s3, file, 'sync.itf', { now: () => T0 + 60 * 60 * 1000 })
    ).resolves.toBe('sync.itf');

    expect(s3.api.initiate).toHaveBeenCalledTimes(1);
    expect(putCallsFor(s3.api)).toEqual([3]);
    expect(s3.api.abort).not.toHaveBeenCalled();
    expect(await sameBytes(s3.completed.get('imports/sync.itf')!, file)).toBe(
      true
    );
  });

  it('re-uploads a saved part whose bytes changed under the same name and size', async () => {
    const s3 = fakeS3();
    s3.down.add(3);
    await expect(upload(s3, makeFile(20 * MB))).rejects.toThrow();
    s3.down.clear();
    s3.api.putPart.mockClear();
    const rebuilt = makeFile(20 * MB, 1, 2);

    await upload(s3, rebuilt);

    expect(putCallsFor(s3.api)).toEqual([2, 3]);
    expect(
      await sameBytes(s3.completed.get('imports/sync.itf')!, rebuilt)
    ).toBe(true);
  });

  it('clears the saved state after a successful complete', async () => {
    const s3 = fakeS3();
    s3.down.add(2);
    await expect(upload(s3, makeFile(20 * MB))).rejects.toThrow();
    expect(await loadUploadStates('test')).toHaveLength(1);
    s3.down.clear();

    await upload(s3, makeFile(20 * MB));

    expect(await loadUploadStates('test')).toEqual([]);
  });

  it('aborts and clears a saved upload older than 7 days, then starts fresh', async () => {
    const s3 = fakeS3();
    const file = makeFile(20 * MB);
    s3.down.add(3);
    await expect(upload(s3, file)).rejects.toThrow();
    s3.down.clear();
    s3.api.putPart.mockClear();

    await upload(s3, file, 'sync.itf', {
      now: () => T0 + STALE_UPLOAD_MS + 1,
    });

    expect(STALE_UPLOAD_MS).toBe(7 * DAY);
    expect(s3.api.abort).toHaveBeenCalledWith({
      uploadId: 'up-1',
      key: 'imports/sync.itf',
    });
    expect(s3.api.initiate).toHaveBeenCalledTimes(2);
    expect(putCallsFor(s3.api)).toEqual([1, 2, 3]);
    expect(await loadUploadStates('test')).toEqual([]);
  });

  it('aborts an older saved upload when a newer ITF replaces it', async () => {
    const s3 = fakeS3();
    s3.down.add(2);
    await expect(upload(s3, makeFile(20 * MB), 'old.itf')).rejects.toThrow();
    s3.down.clear();

    await expect(upload(s3, makeFile(12 * MB, 7), 'new.itf')).resolves.toBe(
      'new.itf'
    );

    expect(s3.api.abort).toHaveBeenCalledWith({
      uploadId: 'up-1',
      key: 'imports/old.itf',
    });
    expect(s3.uploads.has('up-1')).toBe(false);
    expect(await loadUploadStates('test')).toEqual([]);
  });

  it('keeps an older saved upload for a later try when its abort fails', async () => {
    const s3 = fakeS3();
    s3.down.add(2);
    await expect(upload(s3, makeFile(20 * MB), 'old.itf')).rejects.toThrow();
    s3.down.clear();
    s3.api.abort.mockRejectedValueOnce(new MultipartHttpError('busy', 503));

    await upload(s3, makeFile(12 * MB, 7), 'new.itf');

    const saved = await loadUploadStates('test');
    expect(saved.map((s) => s.uploadId)).toEqual(['up-1']);
  });

  it('ignores corrupt saved state and uploads from the start', async () => {
    const s3 = fakeS3();
    await rawPut([
      { key: `sync.itf|${20 * MB}`, uploadId: 42, parts: 'nope' },
      { key: 'junk' },
    ]);

    await expect(upload(s3, makeFile(20 * MB))).resolves.toBe('sync.itf');

    expect(s3.api.abort).not.toHaveBeenCalled();
    expect(putCallsFor(s3.api)).toEqual([1, 2, 3]);
    expect(await loadUploadStates('test')).toEqual([]);
  });

  it('starts over when the saved upload no longer exists on the server', async () => {
    const s3 = fakeS3();
    const file = makeFile(20 * MB);
    s3.down.add(3);
    await expect(upload(s3, file)).rejects.toThrow();
    s3.down.clear();
    s3.uploads.delete('up-1'); // e.g. a bucket lifecycle rule aborted it

    await expect(upload(s3, file)).resolves.toBe('sync.itf');

    expect(s3.api.initiate).toHaveBeenCalledTimes(2);
    expect(await sameBytes(s3.completed.get('imports/sync.itf')!, file)).toBe(
      true
    );
    expect(await loadUploadStates('test')).toEqual([]);
  });

  it('refreshes an expired part URL and retries the part', async () => {
    const s3 = fakeS3();
    const realPut = s3.api.putPart.getMockImplementation()!;
    s3.api.putPart.mockImplementationOnce(async () => {
      throw new MultipartHttpError('Request has expired', 403);
    });
    s3.api.putPart.mockImplementation(realPut);

    await expect(upload(s3, makeFile(5 * MB))).resolves.toBe('sync.itf');

    expect(s3.api.partUrl).toHaveBeenCalledWith({
      filename: 'sync.itf',
      uploadId: 'up-1',
      partNumber: 1,
    });
  });

  it('aborts and saves nothing when the upload is not resumable', async () => {
    const s3 = fakeS3();
    s3.down.add(2);

    await expect(
      upload(s3, makeFile(20 * MB), 'project.ptf', { resumable: false })
    ).rejects.toThrow();

    expect(s3.api.abort).toHaveBeenCalledWith({
      uploadId: 'up-1',
      key: 'imports/project.ptf',
    });
    expect(await loadUploadStates('test')).toEqual([]);
  });
});
