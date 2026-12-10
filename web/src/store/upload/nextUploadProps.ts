import type bugsnagClient from '../../auth/bugsnagClient';
import type { UploadType } from '../../components/UploadType';
import type { MediaFileAttributes } from '../../model';
import type {
  PendingUploadRecord,
  PendingUploadRestore,
} from './pendingMediaUploads';

export interface UploadTerminalFailureInfo {
  localAbsolutePath: string;
  originalFileName: string;
  pendingRecord: PendingUploadRecord;
  cloudRowDeleted: boolean;
  /** Set when POST succeeded but DELETE of the cloud row failed after PUT exhaustion. */
  failedRemoteMediaId?: number;
}

export interface NextUploadProps {
  record: MediaFileAttributes;
  files: File[];
  n: number;
  token: string;
  offline: boolean;
  errorReporter: typeof bugsnagClient;
  uploadType: UploadType;
  /**
   * Called once per file. On failure, errorMessage carries the raw error code
   * (unsupported type, too big, local write, or network) for the caller to
   * surface, and statusNum the HTTP status of the refusal: undefined when no
   * response arrived or the device failed. The Upload Pending drain uses it
   * to tell a refusal that repeats from one that may not (TT-7904).
   */
  cb?: (
    n: number,
    success: boolean,
    data?: MediaFileAttributes,
    errorMessage?: string,
    statusNum?: number
  ) => void;
  onTerminalFailure?: (info: UploadTerminalFailureInfo) => void;
  /** When retrying from the pending queue, pass the entry id to remove after a successful upload. */
  pendingUploadIdToClearOnSuccess?: string;
  /**
   * Domain restore metadata persisted on the pending row so Retry can recreate
   * secondary Orbit links after re-upload (TT-7363).
   */
  pendingRestore?: PendingUploadRestore;
  /**
   * When set, online uploads wait until this is false before staging/POST so first-login
   * ImportTab sync (`importexportBusy`) can finish first.
   */
  getImportExportBusy?: () => boolean;
  /**
   * Project the media belongs to. On web it scopes the Upload Pending Local
   * Media Blob saved before the cloud attempt (ADR 0017 eviction / switch).
   */
  projectId?: string;
  // TODO cleanup: see if we can consolidate the props above, especially the error handling and end behavior ones
}
