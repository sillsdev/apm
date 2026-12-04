/**
 * HTTP side of an S3 multipart upload: the lambda's `/api/s3Files/multipart/*`
 * endpoints and the presigned part PUT. Kept behind the `MultipartApi`
 * interface so `multipartUpload.ts` can be tested against an in-memory S3.
 */
import Axios from 'axios';
import { API_CONFIG } from '../../../api-variable';

const FOLDER = 'imports';

export interface UploadedPart {
  partNumber: number;
  etag: string;
}

export interface MultipartInitiateResponse {
  uploadId: string;
  /** Full S3 key (folder + filename): what `complete` and `abort` take. */
  key: string;
  /** Name the server stored the file under: used for part URLs and import. */
  filename: string;
  /** Presigned PUT URL for each part, in part order (expire after 25 min). */
  parts: string[];
}

export interface MultipartApi {
  initiate(req: {
    filename: string;
    contentType: string;
    parts: number;
  }): Promise<MultipartInitiateResponse>;
  /** A fresh presigned URL for one part (resume, or an expired URL). */
  partUrl(req: {
    filename: string;
    uploadId: string;
    partNumber: number;
  }): Promise<string>;
  /** PUTs one part and resolves with the ETag S3 returned for it. */
  putPart(req: { url: string; body: Blob }): Promise<string>;
  complete(req: {
    uploadId: string;
    key: string;
    parts: UploadedPart[];
  }): Promise<void>;
  abort(req: { uploadId: string; key: string }): Promise<void>;
}

/**
 * A failed request with its HTTP (or S3) status. Status 0 is a network
 * failure. The multipart endpoints answer HTTP 200 and carry S3's status in
 * the body, so 404 here can mean S3's NoSuchUpload.
 */
export class MultipartHttpError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'MultipartHttpError';
    this.status = status;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isInitiateResponse = (
  value: unknown
): value is MultipartInitiateResponse =>
  isRecord(value) &&
  typeof value.uploadId === 'string' &&
  value.uploadId.length > 0 &&
  typeof value.key === 'string' &&
  typeof value.filename === 'string' &&
  Array.isArray(value.parts) &&
  value.parts.every((p) => typeof p === 'string');

/**
 * `complete` and `abort` return the lambda's Fileresponse with S3's status in
 * the body (HTTP is 200 even when S3 refused). Throws when that status is an
 * error, so a refused complete is not taken for a stored file.
 */
const checkBodyStatus = (data: unknown, what: string) => {
  if (!isRecord(data) || typeof data.status !== 'number') return;
  if (data.status >= 300) {
    const msg = typeof data.message === 'string' ? data.message : '';
    throw new MultipartHttpError(
      `multipart ${what} failed: ${data.status} ${msg}`.trim(),
      data.status
    );
  }
};

const putPartXhr = (url: string, body: Blob): Promise<string> =>
  new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url, true);
    xhr.onload = () => {
      if (xhr.status >= 300) {
        reject(
          new MultipartHttpError(
            `part upload failed: ${xhr.status}`,
            xhr.status
          )
        );
        return;
      }
      // Readable only when the bucket's CORS rule exposes ETag. Without it
      // complete cannot succeed, so fail loudly here rather than send ''.
      const etag = xhr.getResponseHeader('ETag');
      if (etag) resolve(etag);
      else reject(new Error('part upload: S3 ETag header is not readable'));
    };
    xhr.onerror = () =>
      reject(new MultipartHttpError('part upload failed: network', 0));
    xhr.onabort = () =>
      reject(new MultipartHttpError('part upload aborted', 0));
    xhr.send(body);
  });

export const createMultipartApi = (token: string | null): MultipartApi => {
  const base = `${API_CONFIG.host}/api/s3Files/multipart`;
  const config = { headers: { Authorization: 'Bearer ' + token } };
  return {
    initiate: async ({ filename, contentType, parts }) => {
      const response = await Axios.post(
        `${base}/initiate`,
        { filename, folder: FOLDER, contentType, parts },
        config
      );
      if (!isInitiateResponse(response.data))
        throw new Error('multipart initiate: unexpected response');
      return response.data;
    },
    partUrl: async ({ filename, uploadId, partNumber }) => {
      const response = await Axios.post(
        `${base}/part`,
        { uploadId, filename, folder: FOLDER, partNumber },
        config
      );
      checkBodyStatus(response.data, 'part');
      // The lambda answers with a Fileresponse, whose URL field is fileURL.
      const url = isRecord(response.data) ? response.data.fileURL : undefined;
      if (typeof url !== 'string' || url.length === 0)
        throw new Error(`multipart part URL missing for part ${partNumber}`);
      return url;
    },
    putPart: ({ url, body }) => putPartXhr(url, body),
    complete: async ({ uploadId, key, parts }) => {
      const response = await Axios.post(
        `${base}/complete`,
        { uploadId, key, parts },
        config
      );
      checkBodyStatus(response.data, 'complete');
    },
    abort: async ({ uploadId, key }) => {
      const response = await Axios.post(
        `${base}/abort`,
        { uploadId, key },
        config
      );
      checkBodyStatus(response.data, 'abort');
    },
  };
};
