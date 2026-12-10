/**
 * In-memory claims on Upload Pending blobs being uploaded in this tab, so a
 * take is never sent twice at once from one tab. Other tabs are kept out by
 * the per-project Web Lock (drainUploadPending).
 */

/**
 * Keys whose upload is running in this tab, with how many attempts hold
 * each. The online-retry drain skips them so a recording is never sent twice
 * at once.
 */
const inFlight = new Map<string, number>();

/** Returns false when the key is already being uploaded. */
export const claimUploadPending = (key: string): boolean => {
  if (inFlight.has(key)) return false;
  inFlight.set(key, 1);
  return true;
};

/**
 * A second attempt at a take already uploading in this tab shares its key
 * (TT-7904): its POST carries the same offline id, so the server returns the
 * same row instead of making a second one. The key stays claimed until
 * every attempt has released it, so the first attempt's release doesn't free
 * it while the second still runs, nor the reverse.
 */
export const joinUploadPending = (key: string): void => {
  inFlight.set(key, (inFlight.get(key) ?? 0) + 1);
};

const idleWaiters = new Set<() => void>();

export const releaseUploadPending = (key: string): void => {
  const holders = (inFlight.get(key) ?? 1) - 1;
  if (holders > 0) {
    inFlight.set(key, holders);
    return;
  }
  inFlight.delete(key);
  if (inFlight.size > 0) return;
  idleWaiters.forEach((resolve) => resolve());
  idleWaiters.clear();
};

/**
 * TT-7913: resolves once no upload is in flight in this tab. A web catch-up
 * waits for it before building its ITF, so a take the drain was sending
 * finishes as a per-item upload (and is then on the server, not local-only)
 * instead of also going in the ITF.
 */
export const whenUploadPendingIdle = (): Promise<void> =>
  inFlight.size === 0
    ? Promise.resolve()
    : new Promise((resolve) => idleWaiters.add(resolve));

export const isUploadPendingInFlight = (key: string): boolean =>
  inFlight.has(key);
