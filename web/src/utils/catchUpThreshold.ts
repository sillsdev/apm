/**
 * Q7 / ADR 0018: the backlog at which web catch-up sends an ITF instead of
 * replaying item by item. The backlog is the queued remote edits plus the
 * Upload Pending takes.
 *
 * Settled at 20 for web and desktop: TT-7909 measured both paths (the
 * "Recommended N" section of docs/compare-itf-indexedDbSync.md). Around 15
 * items they are even; above that the ITF pulls ahead. Applies at a reconnect
 * and at an online start, web reopening included (TT-7904). Keep this the
 * only place it lives.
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
