/** Q7 / ADR 0018: backlog (queued edits plus Upload Pending takes) at which
 * catch-up sends an ITF, web and desktop (TT-7904). TT-7909 measured it:
 * docs/sync-measurements.md "Recommended N". Keep it only here. */
export const CATCH_UP_THRESHOLD = 20;

/** E2E builds only (VITE_E2E_CATCH_UP_THRESHOLD, read in main.tsx): specs
 * can't queue N edits once the edit buttons disable offline. Release builds
 * never set it. */
let e2eThreshold: number | undefined;
export const setE2eCatchUpThreshold = (value: string | undefined) => {
  const n = Number(value);
  e2eThreshold = value && Number.isInteger(n) && n > 0 ? n : undefined;
};

/** True when a backlog this size goes through the catch-up path. */
export const isCatchUpBacklog = (backlog: number) =>
  backlog >= (e2eThreshold ?? CATCH_UP_THRESHOLD);
