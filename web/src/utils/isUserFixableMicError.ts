/**
 * getUserMedia errors the user fixes themselves (permission, no or busy
 * device, a mic that went away). They are not bugs, so they stay out of
 * Bugsnag's error reports.
 */
const USER_FIXABLE_MIC_ERRORS = new Set([
  'NotAllowedError',
  'PermissionDeniedError',
  'SecurityError',
  'NotFoundError',
  'DevicesNotFoundError',
  'NotReadableError',
  'TrackStartError',
  'OverconstrainedError',
]);

export const isUserFixableMicError = (err: unknown): boolean =>
  err instanceof Error && USER_FIXABLE_MIC_ERRORS.has(err.name);
