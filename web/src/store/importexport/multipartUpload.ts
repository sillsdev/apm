/** S3 multipart upload, resumable for ITFs (TT-7910): saved part ETags let a
 * retry send only missing parts, so a failed upload is never aborted; only a
 * stale (7 days) or replaced one is. See docs/offline-sync.md. */
import { logError, Severity } from '../../utils/logErrorService';
import {
  MultipartHttpError,
  type MultipartApi,
  type UploadedPart,
} from './multipartApi';
import {
  deleteUploadState,
  loadUploadStates,
  putUploadState,
  type ErrorReporter,
  type ResumableUploadState,
  type SavedPart,
} from './resumableUploadStore';

const MB = 1024 * 1024;
/** S3's smallest allowed part (all but the last) is 5 MB. */
export const MULTIPART_MIN_SIZE = 5 * MB;
export const PART_SIZE = 8 * MB;
/** A saved upload this old is aborted rather than resumed. */
export const STALE_UPLOAD_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_CONCURRENT_PARTS = 4;
const MAX_TOTAL_PARTS = 10000; // S3 limit
const PART_ATTEMPTS = 5;
const RETRY_BASE_DELAY_MS = 250;
const HTTP_FORBIDDEN = 403; // S3's answer to an expired presigned URL
const HTTP_NOT_FOUND = 404; // S3's NoSuchUpload
const HTTP_BAD_REQUEST = 400; // e.g. S3's InvalidPart on complete

export const shouldUseMultipart = (size: number) => size >= MULTIPART_MIN_SIZE;

export interface UploadMultipartOptions {
  file: Blob;
  filename: string;
  api: MultipartApi;
  /** Save progress and resume later (ITFs); otherwise abort on failure. */
  resumable: boolean;
  errorReporter: ErrorReporter;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/** The saved upload no longer exists on S3 (aborted, or expired by policy). */
class UploadGoneError extends Error {
  constructor() {
    super('multipart upload no longer exists');
    this.name = 'UploadGoneError';
  }
}

const realSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

const isRetryableStatus = (status: number) =>
  status === 0 || status >= 500 || status === 429;

/** Keyed by name and size: a buffer-built ITF has no lastModified, a rebuilt
 * can keep its day-and-hour name. Per-part SHA-256 digests catch same name
 * and size with different bytes. */
export const resumeKey = (filename: string, size: number) =>
  `${filename}|${size}`;

const sha256Hex = async (blob: Blob): Promise<string> => {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    await blob.arrayBuffer()
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
};

/** Part digests need WebCrypto (secure context); without it, no resume. */
const canResume = () => typeof globalThis.crypto?.subtle?.digest === 'function';

interface PartRequest {
  api: MultipartApi;
  uploadId: string;
  filename: string;
  partNumber: number;
  body: Blob;
  url: string | undefined;
  sleep: (ms: number) => Promise<void>;
}

/** Uploads one part, retrying transient failures and refreshing its URL. */
const uploadPart = async (req: PartRequest): Promise<string> => {
  const { api, uploadId, filename, partNumber, body } = req;
  const freshUrl = () => api.partUrl({ filename, uploadId, partNumber });
  let url = req.url ?? (await freshUrl());
  for (let attempt = 1; ; attempt++) {
    try {
      return await api.putPart({ url, body });
    } catch (err) {
      if (!(err instanceof MultipartHttpError)) throw err;
      if (err.status === HTTP_NOT_FOUND) throw new UploadGoneError();
      if (err.status === HTTP_FORBIDDEN) url = await freshUrl();
      else if (!isRetryableStatus(err.status)) throw err;
      if (attempt >= PART_ATTEMPTS) throw err;
      const delay =
        RETRY_BASE_DELAY_MS * 2 ** (attempt - 1) +
        Math.random() * RETRY_BASE_DELAY_MS;
      await req.sleep(delay);
    }
  }
};

/** After the first failure no new part starts, but parts in flight finish
 * (and save their progress) before the failure is rethrown. */
const forEachPart = async (
  partNumbers: number[],
  work: (partNumber: number) => Promise<void>
) => {
  let next = 0;
  let failure: { err: unknown } | undefined;
  const worker = async () => {
    while (!failure && next < partNumbers.length) {
      const partNumber = partNumbers[next++];
      try {
        await work(partNumber);
      } catch (err) {
        failure ??= { err };
      }
    }
  };
  const workers = Math.min(MAX_CONCURRENT_PARTS, partNumbers.length);
  await Promise.all(Array.from({ length: workers }, worker));
  if (failure) throw failure.err;
};

interface Session {
  opts: Required<Omit<UploadMultipartOptions, 'file' | 'filename'>> &
    Pick<UploadMultipartOptions, 'file' | 'filename'>;
  totalParts: number;
}

/** Uploads every part not already saved (and unchanged), then completes;
 * resumes `saved` when given, else initiates a new upload. */
const runUpload = async (
  { opts, totalParts }: Session,
  saved: ResumableUploadState | undefined
): Promise<string> => {
  const { api, file, resumable, errorReporter, now, sleep } = opts;
  let urls: string[] = [];
  let state: ResumableUploadState;
  if (saved) state = saved;
  else {
    const init = await api.initiate({
      filename: opts.filename,
      contentType: file.type || 'application/octet-stream',
      parts: totalParts,
    });
    urls = init.parts;
    state = {
      key: resumeKey(opts.filename, file.size),
      uploadId: init.uploadId,
      s3Key: init.key,
      filename: init.filename,
      size: file.size,
      partSize: PART_SIZE,
      createdAt: now(),
      parts: [],
    };
  }
  const savedParts = new Map(state.parts.map((p) => [p.partNumber, p]));
  // Seeded with the saved parts so a snapshot taken before they are verified
  // still carries them; a part whose bytes changed is replaced when re-sent.
  const done = new Map<number, SavedPart>(savedParts);

  // Saves run one after another so an older snapshot never overwrites a
  // newer one. A failed save only costs resumability, so it is logged.
  let saving = Promise.resolve();
  const save = () => {
    if (!resumable) return saving;
    const snapshot = {
      ...state,
      parts: [...done.values()].sort((a, b) => a.partNumber - b.partNumber),
    };
    saving = saving
      .then(() => putUploadState(snapshot))
      .catch((err: unknown) =>
        logError(
          Severity.info,
          errorReporter,
          `itf upload: could not save progress: ${String(err)}`
        )
      );
    return saving;
  };
  if (!saved) await save();

  const partNumbers = Array.from({ length: totalParts }, (_, i) => i + 1);
  try {
    await forEachPart(partNumbers, async (partNumber) => {
      const start = (partNumber - 1) * PART_SIZE;
      const body = file.slice(start, Math.min(start + PART_SIZE, file.size));
      const sha256 = resumable ? await sha256Hex(body) : '';
      const prior = savedParts.get(partNumber);
      if (prior && prior.sha256 === sha256) {
        done.set(partNumber, prior);
        return;
      }
      const etag = await uploadPart({
        api,
        uploadId: state.uploadId,
        filename: state.filename,
        partNumber,
        body,
        url: urls[partNumber - 1],
        sleep,
      });
      done.set(partNumber, { partNumber, etag, sha256 });
      await save();
    });
    const parts: UploadedPart[] = partNumbers.map((n) => {
      // Safe: forEachPart resolved, so every part number is in `done`.
      const { etag } = done.get(n) as SavedPart;
      return { partNumber: n, etag };
    });
    await api
      .complete({ uploadId: state.uploadId, key: state.s3Key, parts })
      .catch((err: unknown) => {
        if (err instanceof MultipartHttpError && err.status === HTTP_NOT_FOUND)
          throw new UploadGoneError();
        throw err;
      });
  } catch (err) {
    await saving;
    if (!resumable) await abortQuietly(api, state, errorReporter);
    // A rejected part list would be rejected again on every resume.
    else if (
      err instanceof MultipartHttpError &&
      err.status === HTTP_BAD_REQUEST
    )
      await forget(state.key, errorReporter);
    throw err;
  }
  await saving;
  if (resumable) await forget(state.key, errorReporter);
  return state.filename;
};

/** A storage error here must not mask the upload's outcome. A row left behind
 * is harmless: complete answers NoSuchUpload and the next attempt restarts. */
const forget = async (key: string, errorReporter: ErrorReporter) => {
  try {
    await deleteUploadState(key);
  } catch (err) {
    logError(
      Severity.info,
      errorReporter,
      `itf upload: could not clear saved progress: ${String(err)}`
    );
  }
};

const abortQuietly = async (
  api: MultipartApi,
  state: Pick<ResumableUploadState, 'uploadId' | 's3Key'>,
  errorReporter: ErrorReporter
) => {
  try {
    await api.abort({ uploadId: state.uploadId, key: state.s3Key });
  } catch (err) {
    // The upload error is what the user sees; this one only leaves an
    // orphaned upload for the bucket's lifecycle rule to remove.
    logError(
      Severity.info,
      errorReporter,
      `itf upload: abort failed: ${String(err)}`
    );
  }
};

/** Returns the fresh saved upload for `key`; aborts and forgets the rest. Run
 * at upload start, when we are online with a token. An upload whose abort
 * fails is kept, so the next start tries again. */
const takeResumable = async (
  key: string,
  { api, now, errorReporter }: Session['opts']
): Promise<ResumableUploadState | undefined> => {
  let match: ResumableUploadState | undefined;
  for (const state of await loadUploadStates(errorReporter)) {
    const fresh = now() - state.createdAt < STALE_UPLOAD_MS;
    if (state.key === key && fresh && state.partSize === PART_SIZE) {
      match = state;
      continue;
    }
    try {
      await api.abort({ uploadId: state.uploadId, key: state.s3Key });
    } catch (err) {
      const gone =
        err instanceof MultipartHttpError && err.status === HTTP_NOT_FOUND;
      if (!gone) {
        logError(
          Severity.info,
          errorReporter,
          `itf upload: abort of stale upload failed, will retry: ${String(err)}`
        );
        continue;
      }
    }
    await forget(state.key, errorReporter);
  }
  return match;
};

/** Uploads `file` in parts and resolves with the server-side file name. */
export const uploadMultipart = async (
  options: UploadMultipartOptions
): Promise<string> => {
  const opts: Session['opts'] = {
    now: Date.now,
    sleep: realSleep,
    ...options,
    resumable: options.resumable && canResume(),
  };
  const totalParts = Math.ceil(opts.file.size / PART_SIZE);
  if (totalParts > MAX_TOTAL_PARTS) {
    throw new Error(
      `File exceeds maximum size of ${(MAX_TOTAL_PARTS * PART_SIZE) / (1024 * MB)} GB`
    );
  }
  const session: Session = { opts, totalParts };
  if (!opts.resumable) return runUpload(session, undefined);

  const key = resumeKey(opts.filename, opts.file.size);
  const saved = await takeResumable(key, opts);
  try {
    return await runUpload(session, saved);
  } catch (err) {
    if (!(err instanceof UploadGoneError)) throw err;
    await forget(key, opts.errorReporter);
    // Only a resumed upload can vanish under us; start that one over once.
    if (!saved) throw err;
    return runUpload(session, undefined);
  }
};
