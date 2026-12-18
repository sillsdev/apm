// Background Sync (ADR 0016): the worker has no token, so it asks a tab to
// drain. public/upload-pending-sync.js repeats these literals (checked by its
// test) and exists only in production builds; see docs/offline-sync.md.

export const UPLOAD_PENDING_SYNC_TAG = 'upload-pending';

export const UPLOAD_PENDING_DRAIN_MESSAGE = 'UPLOAD_PENDING_DRAIN' as const;

export type UploadPendingDrainMessage = {
  type: typeof UPLOAD_PENDING_DRAIN_MESSAGE;
};

/** `drained`: only parked or not-ready takes are left (TT-7904); `pending`:
 *  some is left; `skipped`: this tab can't drain (no project or token, or
 *  another tab is draining), so the worker asks the next tab. */
export type UploadPendingDrainResult = 'drained' | 'pending' | 'skipped';

/** Sent back on the MessagePort that came with the drain message. */
export type UploadPendingDrainReply = { result: UploadPendingDrainResult };

export const isUploadPendingDrainMessage = (
  data: unknown
): data is UploadPendingDrainMessage =>
  typeof data === 'object' &&
  data !== null &&
  Reflect.get(data, 'type') === UPLOAD_PENDING_DRAIN_MESSAGE;

type SyncManagerLike = { register: (tag: string) => Promise<void> };

/** SyncManager is not in lib.dom, and Safari and Firefox lack it. */
const syncManagerOf = (registration: object): SyncManagerLike | undefined => {
  const sync: unknown = Reflect.get(registration, 'sync');
  if (typeof sync !== 'object' || sync === null) return undefined;
  if (typeof Reflect.get(sync, 'register') !== 'function') return undefined;
  // register was checked to be a function just above.
  return sync as SyncManagerLike;
};

/** Call only while offline: online, the sync fires at once and starts a second
 *  drain. Never rejects. Web only: in Electron `navigator.serviceWorker.ready`
 *  never resolves. */
export const requestUploadPendingBackgroundSync = async (): Promise<void> => {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  try {
    const sync = syncManagerOf(await navigator.serviceWorker.ready);
    await sync?.register(UPLOAD_PENDING_SYNC_TAG);
  } catch {
    // Registration can fail (permission, private mode). Nothing is lost: the
    // online event and the next project open still drain.
  }
};
