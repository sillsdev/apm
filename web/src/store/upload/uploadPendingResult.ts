/**
 * What one attempt at an Upload Pending take came to (TT-7904), so the drain
 * can get past a take that can't go yet instead of stopping at it.
 *
 * - `done`: the take is on the server.
 * - `notReady`: not sent, or sent but not finished, for a reason the network
 *   doesn't explain: it names a passage or source media the remote queue
 *   hasn't sent yet, or the follow-up after the upload (pull, held changes)
 *   failed. A later pass retries it; the drain goes on to the next take.
 * - `transient`: failed in a way a later attempt may not: no response, 5xx,
 *   408, 429, 401 (the token is refreshed). The network is likely down again,
 *   so the drain stops; the next `online` event or sync resumes it.
 * - `permanent`: the server refused it and will refuse the same request
 *   again. The take is parked until the user retries it.
 */
export type UploadPendingResult =
  'done' | 'notReady' | 'transient' | 'permanent';

/**
 * Statuses a repeat of the same request gets again, so retrying on every sync
 * only blocks the takes behind it: 400 malformed, 403 no rights to the
 * project, 404 its plan or passage is gone, 409 conflict, 410 gone, 413 too
 * big, 415 unsupported type, 422 rejected by validation. Everything else
 * (no response, 401, 408, 429, 5xx, any other status) counts as transient:
 * a take is parked only on a refusal known to repeat.
 */
const PERMANENT_UPLOAD_STATUSES: ReadonlySet<number> = new Set([
  400, 403, 404, 409, 410, 413, 415, 422,
]);

/** nextUpload refuses a file it can't send before any request (as HTTP would). */
export const UNSUPPORTED_UPLOAD_STATUS = 415;
export const TOO_BIG_UPLOAD_STATUS = 413;

/** `statusNum` is undefined when no response arrived. */
export const classifyUploadFailure = (
  statusNum: number | undefined
): 'transient' | 'permanent' =>
  statusNum !== undefined && PERMANENT_UPLOAD_STATUSES.has(statusNum)
    ? 'permanent'
    : 'transient';

/** Drain status for a failed S3 PUT: S3's refusals (400 RequestTimeout, 403
 * expired URL) clear with a new POST, so not permanent. */
export const s3PutDrainStatus = (statusNum: number): number | undefined =>
  classifyUploadFailure(statusNum) === 'permanent' ? undefined : statusNum;
