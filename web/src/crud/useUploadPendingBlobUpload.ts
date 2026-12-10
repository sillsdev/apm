import { useCallback, useContext } from 'react';
import { useDispatch } from 'react-redux';
import Memory from '@orbit/memory';
import JSONAPISource from '@orbit/jsonapi';
import { IndexedDBSource } from '@orbit/indexeddb';
import { useGetGlobal } from '../context/useGlobal';
import { TokenContext } from '../context/TokenProvider';
import { MediaFileAttributes } from '../model';
import * as actions from '../store';
import { completePendingUploadRetry } from '../store/upload/completePendingUploadRetry';
import type { UploadTerminalFailureInfo } from '../store/upload/actions';
import {
  parkUploadPending,
  type UploadPendingEntry,
} from '../store/upload/uploadPendingBlobs';
import {
  classifyUploadFailure,
  type UploadPendingResult,
} from '../store/upload/uploadPendingResult';
import { infoMsg } from '../utils/infoMsg';
import { logError, Severity } from '../utils/logErrorService';
import { resolvePendingRecordForServer } from './localOnlyMedia';

export interface UploadPendingBlobOptions {
  onTerminalFailure?: (info: UploadTerminalFailureInfo) => void;
}

/**
 * Web: returns a function that uploads one Upload Pending Local Media Blob
 * through `nextUpload`, finishing the Orbit restore on success. The promise
 * resolves with what the attempt came to (see UploadPendingResult) and never
 * rejects, because `nextUpload` calls `cb` on every path. A take the server
 * refused for good is parked, so later drains skip it (TT-7904).
 */
export function useUploadPendingBlobUpload(): (
  entry: UploadPendingEntry,
  options?: UploadPendingBlobOptions
) => Promise<UploadPendingResult> {
  const dispatch = useDispatch();
  const getGlobal = useGetGlobal();
  const accessToken = useContext(TokenContext)?.state?.accessToken ?? '';

  return useCallback(
    (entry, options) =>
      new Promise<UploadPendingResult>((resolve) => {
        const coordinator = getGlobal('coordinator');
        // The coordinator registers these sources under these names at startup.
        const memory = coordinator?.getSource('memory') as Memory | undefined;
        const remote = coordinator?.getSource('remote') as
          JSONAPISource | undefined;
        const backup = coordinator?.getSource('backup') as
          IndexedDBSource | undefined;
        const reporter = getGlobal('errorReporter');
        // A take recorded offline can name records made offline too: its
        // passage, or the take it was recorded against. The drain runs oldest
        // first and the remote queue sends new passages, so they are normally
        // on the server by now; if not, wait for a later pass.
        const record = memory
          ? resolvePendingRecordForServer(memory, entry.request.record)
          : { ...entry.request.record };
        if (!record) {
          resolve('notReady');
          return;
        }
        const park = async (statusNum: number) => {
          try {
            await parkUploadPending(entry.key, statusNum);
          } catch (err: unknown) {
            // Not parked: the next drain tries it again and parks it then.
            logError(
              Severity.error,
              reporter,
              infoMsg(err as Error, 'park Upload Pending take failed')
            );
          }
        };
        dispatch(
          actions.nextUpload({
            // The snapshot was taken from a MediaFileAttributes record at
            // upload time and validated when read back from IndexedDB.
            record: record as unknown as MediaFileAttributes,
            files: [entry.file],
            n: 0,
            token: accessToken,
            offline: false,
            errorReporter: reporter,
            uploadType: entry.request.uploadType,
            projectId: entry.projectId,
            pendingUploadIdToClearOnSuccess: entry.key,
            pendingRestore: entry.request.restore,
            getImportExportBusy: () => Boolean(getGlobal('importexportBusy')),
            onTerminalFailure: options?.onTerminalFailure,
            cb: async (_n, success, data, _message, statusNum) => {
              if (!success) {
                const result = classifyUploadFailure(statusNum);
                if (result === 'permanent' && statusNum !== undefined)
                  await park(statusNum);
                resolve(result);
                return;
              }
              try {
                const stringId = (data as { stringId?: string } | undefined)
                  ?.stringId;
                if (stringId && memory && remote && backup) {
                  // The upload sent entry.key as offlineId, so this pull
                  // also replaces a take's local-only record (TT-7907).
                  await completePendingUploadRetry({
                    stringId,
                    restore: entry.request.restore,
                    memory,
                    remote,
                    backup,
                    reporter,
                    user: getGlobal('user'),
                  });
                }
                resolve('done');
              } catch (err: unknown) {
                // The audio is on the server; the take stays Upload Pending
                // and a later pass finishes it without a second PUT. It is
                // no sign the network is down, so the drain goes on.
                resolve('notReady');
                // nextUpload logs it and leaves the take Upload Pending.
                throw err;
              }
            },
            // nextUpload is a thunk; the store's dispatch type doesn't model it.
          }) as never
        );
      }),
    // getGlobal is left out: useGetGlobal returns a new function every render,
    // and it reads live global state, so the closure never goes stale.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [accessToken, dispatch]
  );
}
