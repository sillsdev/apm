/** Changes held on a local-only take's Upload Pending row (splitLocalOnlyOps)
 * until it is on the server. Apart from uploadPendingBlobs so the replay
 * paths need only the blob store. */
import type Memory from '@orbit/memory';
import type { RecordOperation } from '@orbit/records';
import { heldOpsToReplay } from '../../crud/localOnlyMedia';
import {
  getLocalMediaBlob,
  updateLocalMediaBlobUploadRequest,
} from '../../utils/localMediaBlobStore';

const heldIn = (request: unknown): RecordOperation[] => {
  const held = (request as { held?: unknown } | undefined)?.held;
  return Array.isArray(held) ? (held as RecordOperation[]) : [];
};

/** Keeps changes to a local-only take, or links to it, on its row until the
 * take is on the server. A take with no row (discarded) needs none. */
export const holdUploadPendingOps = async (
  key: string,
  ops: RecordOperation[]
): Promise<void> => {
  if (ops.length === 0) return;
  await updateLocalMediaBlobUploadRequest(key, (request) =>
    typeof request === 'object' && request !== null
      ? { ...request, held: [...heldIn(request), ...ops] }
      : request
  );
};

/** The changes held for the take whose blob key is `key`, oldest first. */
export const uploadPendingHeldOps = async (
  key: string
): Promise<RecordOperation[]> =>
  heldIn((await getLocalMediaBlob(key))?.uploadRequest);

/** Forgets the first `count` held changes once they are replayed; any held
 * since stay for the next replay. */
export const clearUploadPendingHeldOps = async (
  key: string,
  count: number
): Promise<void> => {
  await updateLocalMediaBlobUploadRequest(key, (request) => {
    if (typeof request !== 'object' || request === null) return request;
    const { held: _held, ...rest } = request as Record<string, unknown>;
    const left = heldIn(request).slice(count);
    return left.length > 0 ? { ...rest, held: left } : rest;
  });
};

/** The replay running for each take in this tab. The pull and the drain can
 * both replay a take, and two at once would both send what they read. */
const replaying = new Map<string, Promise<void>>();

/** Once take `key` is on the server, replays its held changes onto
 * `recordId`, the record now standing for the server row; memory.update
 * sends them through the remote queue. One replay per take at a time. */
export const replayUploadPendingHeldOps = (
  memory: Memory,
  key: string,
  recordId: string
): Promise<void> => {
  const before = replaying.get(key) ?? Promise.resolve();
  const run = before
    .catch(() => undefined)
    .then(() => replayHeldOps(memory, key, recordId));
  const settled = run.catch(() => undefined);
  replaying.set(key, settled);
  void settled.then(() => {
    if (replaying.get(key) === settled) replaying.delete(key);
  });
  return run;
};

const replayHeldOps = async (
  memory: Memory,
  key: string,
  recordId: string
): Promise<void> => {
  const held = await uploadPendingHeldOps(key);
  if (held.length === 0) return;
  const ops = heldOpsToReplay(
    memory,
    held.map((op) => ({ take: key, op })),
    recordId
  );
  if (ops.length > 0) await memory.update(() => ops);
  await clearUploadPendingHeldOps(key, held.length);
};
