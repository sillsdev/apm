/**
 * Q7 / ADR 0018: the backlog at which web catch-up sends an ITF instead of
 * replaying item by item. The backlog is the queued remote edits plus the
 * Upload Pending takes.
 *
 * Provisional. TT-7909 measures 5, 50 and 500 takes plus edits through both
 * paths and sets the final value here; keep this the only place it lives.
 */
export const CATCH_UP_THRESHOLD = 20;

/**
 * End-to-end builds only: the specs can't queue N edits through the UI once
 * the app sees the network is down (the edit buttons go disabled), so an e2e
 * build sets a lower N with VITE_E2E_CATCH_UP_THRESHOLD (read in main.tsx).
 * A release build never sets it, so N stays CATCH_UP_THRESHOLD.
 */
let e2eThreshold: number | undefined;
export const setE2eCatchUpThreshold = (value: string | undefined) => {
  const n = Number(value);
  e2eThreshold = value && Number.isInteger(n) && n > 0 ? n : undefined;
};

/** True when a backlog this size goes through the catch-up path. */
export const isCatchUpBacklog = (backlog: number) =>
  backlog >= (e2eThreshold ?? CATCH_UP_THRESHOLD);
