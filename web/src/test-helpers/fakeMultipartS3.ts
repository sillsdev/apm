import {
  MultipartHttpError,
  type MultipartApi,
} from '../store/importexport/multipartApi';

interface FakeUpload {
  key: string;
  filename: string;
  parts: Map<number, { etag: string; body: Blob }>;
}

/**
 * In-memory S3 behind the lambda's multipart endpoints. `down` holds part
 * numbers whose PUT fails like a dropped connection (status 0).
 */
export const fakeS3 = () => {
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

/** Part numbers PUT so far, in order. */
export const putCallsFor = (api: ReturnType<typeof fakeS3>['api']) =>
  api.putPart.mock.calls
    .map(([{ url }]) => Number(url.split('/').pop()))
    .sort((a, b) => a - b);
