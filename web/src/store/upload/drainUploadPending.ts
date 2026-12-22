import {
  isUploadPendingInFlight,
  type UploadPendingEntry,
} from './uploadPendingBlobs';
import type { UploadPendingResult } from './uploadPendingResult';

/** How a drain pass ended. */
export interface UploadPendingDrainPass {
  /** Ended early: a take failed transiently (network likely down again), or
   *  a catch-up ITF held the drain. */
  stopped: boolean;
  /** Takes left for a later pass because they were not ready. */
  notReady: ReadonlySet<string>;
}

/** Not-ready or refused takes don't block those behind (TT-7904); a transient
 *  failure stops, as the next `online` resumes. TT-7913: `held` (a catch-up
 *  ITF is running) stops before a take; the run's end requests the next. */
export const drainUploadPending = async (
  entries: UploadPendingEntry[],
  upload: (entry: UploadPendingEntry) => Promise<UploadPendingResult>,
  held: () => boolean = () => false
): Promise<UploadPendingDrainPass> => {
  const notReady = new Set<string>();
  for (const entry of entries) {
    if (held()) return { stopped: true, notReady };
    if (isUploadPendingInFlight(entry.key)) continue;
    const result = await upload(entry);
    if (result === 'transient') return { stopped: true, notReady };
    if (result === 'notReady') notReady.add(entry.key);
  }
  return { stopped: false, notReady };
};

const hasWebLocks = (): boolean =>
  typeof navigator !== 'undefined' && 'locks' in navigator;

const drainLockName = (projectId: string): string =>
  `upload-pending-drain:${projectId}`;

/** Upload claims are per tab, so a project Web Lock keeps two tabs from
 *  uploading the same blob; `busy` when another tab drains. Unlocked where
 *  Web Locks is missing (Safari before 15.4, jsdom). */
export const withProjectDrainLock = async <T>(
  projectId: string,
  drain: () => Promise<T>,
  busy: T
): Promise<T> => {
  if (!hasWebLocks()) return drain();
  return navigator.locks.request(
    drainLockName(projectId),
    { ifAvailable: true },
    async (lock) => (lock ? drain() : busy)
  );
};

/** Waits for the lock (TT-7904): user-started uploads (Upload all, Retry)
 *  must not run beside a drain, yet must still run after it, since it may
 *  have skipped the takes asked for. */
export const waitForProjectDrainLock = async <T>(
  projectId: string,
  drain: () => Promise<T>
): Promise<T> => {
  if (!hasWebLocks()) return drain();
  return navigator.locks.request(drainLockName(projectId), drain);
};
