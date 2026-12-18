/** One attempt's outcome (TT-7904), so the drain can get past a take that
 * can't go yet. notReady: skip; transient: stop (network likely down);
 * permanent: park. See docs/offline-sync.md. */
export type UploadPendingResult =
  'done' | 'notReady' | 'transient' | 'permanent';

/** Statuses a repeat of the request gets again, so retrying only blocks the
 * takes behind. All others count as transient: a take is parked only on a
 * refusal known to repeat. */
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
