import {
  getLocalMediaBlob,
  touchLocalMediaBlob,
} from '../utils/localMediaBlobStore';
import {
  logError,
  Severity,
  type ErrorReporter,
} from '../utils/logErrorService';

/** Web local-first playback: the Local Media Blob, else undefined for cloud.
 * `ids` from `localMediaBlobIds`. A failed IndexedDB read is logged as info
 * and treated as not found, since the cloud copy is still reachable. */
export const findLocalMediaBlob = async (
  ids: readonly string[],
  reporter: ErrorReporter
): Promise<Blob | undefined> => {
  if (ids.length === 0) return undefined;
  let record;
  try {
    record = await getLocalMediaBlob(...ids);
  } catch (err) {
    logError(
      Severity.info,
      reporter,
      `Local Media Blob read failed for ${ids.join(', ')}; using cloud: ${String(err)}`
    );
    return undefined;
  }
  if (!record) return undefined;
  // Feeds later least-recently-used eviction (ADR 0017). Not awaited so
  // playback doesn't wait on a write; a lost timestamp only shifts eviction
  // order, so a failure is logged as info.
  touchLocalMediaBlob(record.key).catch((err: unknown) =>
    logError(
      Severity.info,
      reporter,
      `Local Media Blob touch failed for ${record.key}: ${String(err)}`
    )
  );
  // The store keeps the MIME type beside the bytes; a Blob that lost its
  // type (some writers pass raw bytes) would leave the player guessing.
  return record.blob.type || !record.contentType
    ? record.blob
    : record.blob.slice(0, record.blob.size, record.contentType);
};
