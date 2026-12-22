import type bugsnagClient from '../../auth/bugsnagClient';
import type { UploadType } from '../../components/UploadType';
import type { MediaFileAttributes } from '../../model';
import type {
  PendingUploadIdentity,
  PendingUploadMediaRecord,
  PendingUploadRecord,
  PendingUploadRestore,
} from './pendingMediaUploads';

/** A Pending Uploads row without the fields the queue fills in. */
export type TakeQueuePatch = Omit<PendingUploadRecord, 'id' | 'failedAt'>;

/** What both platforms need to keep track of one take nextUpload sends. */
export interface UploadTakeArgs {
  file: File;
  uploadType: UploadType;
  /** A fresh copy of the record to store with the take. */
  snapshot: () => PendingUploadMediaRecord;
  identity: PendingUploadIdentity;
  restore?: PendingUploadRestore;
  /** Set by a Retry: the desktop row id or web blob key being retried. */
  retryId?: string;
  /** False for a project resource, which is never kept for a retry. */
  queueForRetry: boolean;
  projectId: string;
  name: string;
  errorReporter: typeof bugsnagClient;
}

/** One platform's copy of a take while nextUpload sends it: desktop keeps a
 * Pending Uploads row, web an Upload Pending blob (docs/offline-sync.md). */
export interface UploadTake {
  /** Before the cloud attempt; resolves with the offline id to POST with. */
  protect: (localAbsolutePath: string) => Promise<string | undefined>;
  /** The server row an earlier attempt already sent this take's audio to. */
  audioSentTo: () => Promise<string | undefined>;
  markAudioSent: (mediafileId: string | undefined) => Promise<void>;
  succeeded: (mediafileId: string | undefined) => Promise<void>;
  terminalFailure: (
    patch: TakeQueuePatch,
    keptRow: string | undefined
  ) => Promise<PendingUploadRecord>;
  /** Web: the take is safe on this device, so later steps can use it. */
  savedOnDevice: (
    record: MediaFileAttributes,
    statusNum: number | undefined,
    cloudRowDeleted: boolean
  ) => MediaFileAttributes | undefined;
  /** The attempt has ended. */
  release: () => void;
}
