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
import type { PendingUploadIdentity } from './pendingMediaUploads';
import type { UploadPendingRequest } from './uploadPendingBlobs';
import { requestUploadPendingBackgroundSync } from './uploadPendingBackgroundSync';
import { localMediaPath } from '../../utils/localMediaPath';
import type { UploadTake, UploadTakeArgs } from './uploadTake';

/** What every step needs to report a failure against this take. */
export interface UploadPendingReport {
  name: string;
  errorReporter: typeof bugsnagClient;
}

/** Runs `work`; a failure is logged as `what` and gives `fallback`. */
const logged = async <T>(
  work: () => Promise<T>,
  what: string,
  { name, errorReporter }: UploadPendingReport,
  fallback: T
): Promise<T> => {
  try {
    return await work();
  } catch (err: unknown) {
    logError(
      Severity.error,
      errorReporter,
      infoMsg(err as Error, `${what}: ${name}`)
    );
    return fallback;
  }
};

interface ProtectOnDeviceProps extends UploadPendingReport {
  /** The blob key a Retry passed in, if any. */
  retryKey?: string;
  projectId: string;
  identity: PendingUploadIdentity;
  file: File;
  request: UploadPendingRequest;
}

/** Saves the take as an Upload Pending blob before the cloud attempt and
 * claims its key; undefined when the device save failed (upload still goes). */
const protectOnDevice = async ({
  retryKey,
  projectId,
  identity,
  file,
  request,
  ...report
}: ProtectOnDeviceProps): Promise<string | undefined> => {
  let key: string | undefined;
  const saved = await logged(
    async () => {
      const existing =
        retryKey ??
        (await findUploadPendingKeyForIdentity(projectId, identity, file.size));
      if (existing && !claimUploadPending(existing)) {
        // TT-7904: already uploading in this tab. Share its key (a new key is a
        // new offline id, so a second mediafile) and leave its blob alone.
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
      // Offline only: online, Background Sync would start a second drain now.
      if (!navigator.onLine) void requestUploadPendingBackgroundSync();
      return key;
    },
    'save on this device failed',
    report,
    undefined
  );
  if (saved === undefined && key) releaseUploadPending(key);
  return saved;
};

/** The server was never reached and the take is safe as an Upload Pending
 * blob: useMediaUpload makes a local-only mediafile from its key. */
const savedOnDeviceRecord = (
  record: MediaFileAttributes,
  uploadPendingKey: string
): MediaFileAttributes & { uploadPendingKey: string } => ({
  ...record,
  audioUrl: localMediaPath(uploadPendingKey),
  uploadPendingKey,
});

/** Web: the take is an Upload Pending blob; its key is the offline id. */
export const webTake = ({
  file,
  uploadType,
  snapshot,
  identity,
  restore,
  retryId,
  projectId,
  name,
  errorReporter,
}: UploadTakeArgs): UploadTake => {
  const report = { name, errorReporter };
  let key: string | undefined;

  return {
    protect: async () => {
      key = await protectOnDevice({
        retryKey: retryId,
        projectId,
        identity,
        file,
        request: {
          uploadType,
          record: snapshot(),
          ...(restore ? { restore } : {}),
        },
        ...report,
      });
      return key;
    },
    audioSentTo: async () =>
      key
        ? logged(
            () => uploadPendingAudioSentTo(key as string),
            'read audio sent failed',
            report,
            undefined
          )
        : undefined,
    markAudioSent: async (mediafileId) => {
      if (!key) return;
      const k = key;
      // On failure a later attempt sends the audio again, and a discard would
      // delete the uploaded row.
      await logged(
        () => markUploadPendingAudioSent(k, mediafileId),
        'note audio sent failed',
        report,
        undefined
      );
    },
    succeeded: async (mediafileId) => {
      if (!key) return;
      const k = key;
      // On failure the blob stays Upload Pending: a duplicate later, no lost audio.
      await logged(
        () =>
          settleUploadPending({
            key: k,
            mediafileId,
            projectId,
            identity,
            retry: retryId !== undefined,
          }),
        'mark Cloud-backed failed',
        report,
        undefined
      );
    },
    terminalFailure: async (patch, keptRow) => {
      if (key) {
        const k = key;
        // On failure the retry count and kept row are lost; the take is safe.
        await logged(
          () => recordUploadPendingFailure(k, keptRow),
          'count upload retry failed',
          report,
          undefined
        );
      }
      // Only feeds the failure message; web keeps no localStorage row.
      return { ...patch, id: key ?? '', failedAt: new Date().toISOString() };
    },
    savedOnDevice: (record, statusNum, cloudRowDeleted) =>
      key && statusNum === undefined && cloudRowDeleted
        ? savedOnDeviceRecord(record, key)
        : undefined,
    release: () => {
      if (key) releaseUploadPending(key);
    },
  };
};
