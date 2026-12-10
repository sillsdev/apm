/**
 * Web side of nextUpload: the Upload Pending Local Media Blob saved before
 * the cloud attempt (ADR 0016) and the kept cloud row recorded with it
 * (TT-7907). Every step here logs its own failure and never rejects.
 */
import { infoMsg, logError, Severity } from '../../utils';
import bugsnagClient from '../../auth/bugsnagClient';
import { MediaFileAttributes } from '../../model';
import {
  claimUploadPending,
  findUploadPendingKeyForIdentity,
  joinUploadPending,
  newUploadPendingKey,
  markUploadPendingAudioSent,
  recordUploadPendingFailure,
  releaseUploadPending,
  saveUploadPendingBlob,
  settleUploadPending,
  uploadPendingAudioSentTo,
} from './uploadPendingBlobs';
import type {
  PendingUploadIdentity,
  PendingUploadRecord,
} from './pendingMediaUploads';
import type { UploadPendingRequest } from './uploadPendingBlobs';
import { requestUploadPendingBackgroundSync } from './uploadPendingBackgroundSync';
import { localMediaPath } from '../../utils/localMediaPath';

/** What every step needs to report a failure against this take. */
export interface UploadPendingReport {
  name: string;
  errorReporter: typeof bugsnagClient;
}

export interface ProtectOnDeviceProps extends UploadPendingReport {
  /** The blob key a Retry passed in, if any. */
  retryKey?: string;
  projectId: string;
  identity: PendingUploadIdentity;
  file: File;
  request: UploadPendingRequest;
}

/**
 * Save the recording as an Upload Pending Local Media Blob before the cloud
 * attempt, so a failed or interrupted upload never loses it. Returns the
 * claimed blob key, or undefined when the device save failed; the upload
 * still proceeds since the cloud may yet succeed. The caller releases the
 * key when its attempt ends.
 */
export const protectOnDevice = async ({
  retryKey,
  projectId,
  identity,
  file,
  request,
  name,
  errorReporter,
}: ProtectOnDeviceProps): Promise<string | undefined> => {
  let key: string | undefined;
  try {
    const existing =
      retryKey ??
      (await findUploadPendingKeyForIdentity(projectId, identity, file.size));
    if (existing && !claimUploadPending(existing)) {
      // TT-7904: that take is already uploading in this tab. A copy under a
      // new key would be a new offline id, so the server would make a second
      // mediafile. Share the key instead, and leave its blob alone: the
      // running attempt may be about to mark it Cloud-backed, which a re-save
      // would undo.
      joinUploadPending(existing);
      return existing;
    }
    key = existing ?? newUploadPendingKey();
    if (key !== existing) claimUploadPending(key);
    await saveUploadPendingBlob({
      key,
      projectId,
      file,
      request,
      isRetry: retryKey !== undefined,
    });
    if (!navigator.onLine) {
      // Offline: the browser wakes an open tab to drain once connectivity
      // returns. Online, registering would fire at once and start a
      // second drain beside this upload. Never rejects (catches inside).
      void requestUploadPendingBackgroundSync();
    }
    return key;
  } catch (err: unknown) {
    if (key) releaseUploadPending(key);
    logError(
      Severity.error,
      errorReporter,
      infoMsg(err as Error, `save on this device failed: ${name}`)
    );
    return undefined;
  }
};

/** The upload succeeded: mark the blob Cloud-backed. */
export const settleOnDevice = async (
  props: {
    key: string;
    mediafileId: string | undefined;
    projectId: string;
    identity: PendingUploadIdentity;
  } & UploadPendingReport
): Promise<void> => {
  const { name, errorReporter, ...settle } = props;
  try {
    await settleUploadPending(settle);
  } catch (err: unknown) {
    // The blob stays Upload Pending, so a later retry uploads it
    // again: a duplicate in the cloud, but no lost audio.
    logError(
      Severity.error,
      errorReporter,
      infoMsg(err as Error, `mark Cloud-backed failed: ${name}`)
    );
  }
};

/**
 * The upload failed: the blob stays Upload Pending for the online retry.
 * Counts the retry and records any kept cloud row.
 */
export const recordFailureOnDevice = async (
  key: string,
  keptRow: string | undefined,
  { name, errorReporter }: UploadPendingReport
): Promise<void> => {
  try {
    await recordUploadPendingFailure(key, keptRow);
  } catch (err: unknown) {
    // The retry count, and any kept cloud row, are lost; the blob is
    // still Upload Pending, so the take itself is safe.
    logError(
      Severity.error,
      errorReporter,
      infoMsg(err as Error, `count upload retry failed: ${name}`)
    );
  }
};

/**
 * recordFailureOnDevice, returning a record that only feeds the failure
 * message; no localStorage row is kept on web.
 */
export const webTerminalFailure = async (
  key: string | undefined,
  patch: Omit<PendingUploadRecord, 'id' | 'failedAt'>,
  keptRow: string | undefined,
  report: UploadPendingReport
): Promise<PendingUploadRecord> => {
  if (key) await recordFailureOnDevice(key, keptRow, report);
  return { ...patch, id: key ?? '', failedAt: new Date().toISOString() };
};

/**
 * The PUT finished: remember the row the audio reached (TT-7904), and that
 * the kept row now has audio, so a discard must not delete it (TT-7907).
 */
export const markAudioSentOnDevice = async (
  key: string,
  mediafileId: string | undefined,
  { name, errorReporter }: UploadPendingReport
): Promise<void> => {
  try {
    await markUploadPendingAudioSent(key, mediafileId);
  } catch (err: unknown) {
    // A later attempt then sends the audio again, and a discard of this take
    // would delete its uploaded row.
    logError(
      Severity.error,
      errorReporter,
      infoMsg(err as Error, `note audio sent failed: ${name}`)
    );
  }
};

/**
 * The server mediafile an earlier attempt already sent this take's audio to,
 * if any (TT-7904). Undefined when it can't be read: the PUT then repeats.
 */
export const audioSentToOnDevice = async (
  key: string,
  { name, errorReporter }: UploadPendingReport
): Promise<string | undefined> => {
  try {
    return await uploadPendingAudioSentTo(key);
  } catch (err: unknown) {
    logError(
      Severity.error,
      errorReporter,
      infoMsg(err as Error, `read audio sent failed: ${name}`)
    );
    return undefined;
  }
};

/**
 * The server was never reached and the take is safe as an Upload Pending
 * blob, so hand its key back. useMediaUpload creates a local-only mediafile
 * from it (localOnlyMedia), letting later steps use the take offline.
 */
export const savedOnDeviceRecord = (
  record: MediaFileAttributes,
  uploadPendingKey: string
): MediaFileAttributes & { uploadPendingKey: string } => ({
  ...record,
  audioUrl: localMediaPath(uploadPendingKey),
  uploadPendingKey,
});
