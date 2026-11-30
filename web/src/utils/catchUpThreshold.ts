/**
 * Q7 / ADR 0018: the backlog at which web catch-up sends an ITF instead of
 * replaying item by item. The backlog is the queued remote edits plus the
 * Upload Pending takes.
 *
 * Provisional. TT-7909 measures 5, 50 and 500 takes plus edits through both
 * paths and sets the final value here; keep this the only place it lives.
 */
export const CATCH_UP_THRESHOLD = 20;

/** True when a backlog this size goes through the catch-up path. */
export const isCatchUpBacklog = (backlog: number) =>
  backlog >= CATCH_UP_THRESHOLD;
