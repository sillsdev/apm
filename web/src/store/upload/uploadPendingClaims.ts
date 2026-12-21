/** In-memory claims so a take is never sent twice at once from one tab. Other
 * tabs are kept out by the per-project Web Lock (drainUploadPending). */

/** Keys uploading in this tab, with how many attempts hold each; the
 * online-retry drain skips them. */
const inFlight = new Map<string, number>();

/** Returns false when the key is already being uploaded. */
export const claimUploadPending = (key: string): boolean => {
  if (inFlight.has(key)) return false;
  inFlight.set(key, 1);
  return true;
};

/** TT-7904: a second attempt shares the key (same offline id, so same server
 * row). The key stays claimed until every attempt releases it, so one
 * attempt's release can't free it while another still runs. */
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

/** TT-7913: resolves once no upload is in flight in this tab. A web catch-up
 * waits for it so a take the drain was sending isn't also put in the ITF. */
export const whenUploadPendingIdle = (): Promise<void> =>
  inFlight.size === 0
    ? Promise.resolve()
    : new Promise((resolve) => idleWaiters.add(resolve));

export const isUploadPendingInFlight = (key: string): boolean =>
  inFlight.has(key);
