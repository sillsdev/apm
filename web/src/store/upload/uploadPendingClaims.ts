/**
 * In-memory claims on Upload Pending blobs being uploaded in this tab, so a
 * take is never sent twice at once from one tab. Other tabs are kept out by
 * the per-project Web Lock (drainUploadPending).
 */

/**
 * Keys whose upload is running in this tab. The online-retry drain skips
 * them so a recording is never sent twice at once.
 */
const inFlight = new Set<string>();

/** Returns false when the key is already being uploaded. */
export const claimUploadPending = (key: string): boolean => {
  if (inFlight.has(key)) return false;
  inFlight.add(key);
  return true;
};

const idleWaiters = new Set<() => void>();

export const releaseUploadPending = (key: string): void => {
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
