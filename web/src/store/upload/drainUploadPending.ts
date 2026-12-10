import {
  isUploadPendingInFlight,
  type UploadPendingEntry,
} from './uploadPendingBlobs';
import type { UploadPendingResult } from './uploadPendingResult';

/** How a drain pass ended. */
export interface UploadPendingDrainPass {
  /**
   * The pass ended early: a take failed transiently (the network is likely
   * down again), or a catch-up ITF held the drain.
   */
  stopped: boolean;
  /** Takes left for a later pass because they were not ready. */
  notReady: ReadonlySet<string>;
}

/**
 * Uploads entries one at a time, oldest first. A take that is not ready or
 * that the server refused for good doesn't hold up the ones behind it
 * (TT-7904); a transient failure stops the drain, since the network is likely
 * down again and the next `online` event resumes it. TT-7913: `held` is asked
 * before each take; when it says so (a catch-up ITF is deciding or sending)
 * the drain stops there, and the run's end requests the next one.
 */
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

/**
 * Runs `drain` while holding this project's Web Lock, so two tabs never drain
 * the same project at once: upload claims live in each tab's memory, and two
 * drains would upload the same blob. Returns `busy` without draining when
 * another tab holds the lock, since its drain covers the same blobs. Runs
 * unlocked where Web Locks is missing (Safari before 15.4, jsdom).
 */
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

/**
 * Like withProjectDrainLock, but waits for the lock instead of giving up
 * (TT-7904). For uploads the user started (the leave gate's Upload all, the
 * Pending Uploads dialog's Retry): they must not run beside a drain in this
 * or another tab, yet must still run once that drain ends, since it may have
 * skipped the takes the user asked for.
 */
export const waitForProjectDrainLock = async <T>(
  projectId: string,
  drain: () => Promise<T>
): Promise<T> => {
  if (!hasWebLocks()) return drain();
  return navigator.locks.request(drainLockName(projectId), drain);
};
