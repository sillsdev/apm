import { isElectron } from '../../../api-variable';
import {
  UPLOAD_LIST,
  UPLOAD_ITEM_PENDING,
  UPLOAD_ITEM_CREATED,
  UPLOAD_ITEM_SUCCEEDED,
  UPLOAD_ITEM_FAILED,
  UPLOAD_COMPLETE,
  UploadMsgs,
} from './types';
import { infoMsg, logError, Severity } from '../../utils';
import { DateTime } from 'luxon';
import type { NextUploadProps } from './nextUploadProps';
import {
  s3PutDrainStatus,
  TOO_BIG_UPLOAD_STATUS,
  UNSUPPORTED_UPLOAD_STATUS,
} from './uploadPendingResult';
import { typeLimit } from '../../utils/typeLimit';
import { UploadType } from '../../components/UploadType';
import { Dispatch } from 'redux';
import { MediaFileAttributes } from '../../model';
import {
  sleepMs,
  uploadRetryDelayMs,
  UPLOAD_MAX_ATTEMPTS,
  waitForImportExportIdle,
} from './uploadRetry';
import {
  PendingUploadIdentity,
  PendingUploadMediaRecord,
} from './pendingMediaUploads';
import { flushKeptRowDeletes } from './flushKeptRowDeletes';
import { toVnd, withOfflineId } from './mediaUploadVnd';
import { postMediafileWithRetries } from './postMediafile';
import {
  deleteMediaAfterFailedUploadWithRetries,
  uploadFile,
  UploadFileReject,
} from './uploadFile';
import { stageFileForOnlineUpload, writeFileLocal } from './writeFileLocal';
import { webTake } from './webUploadPending';
import { desktopTake } from './desktopUploadTake';
import type { UploadTake } from './uploadTake';

export {
  deleteMediaAfterFailedUploadWithRetries,
  uploadFile,
  UploadFileReject,
} from './uploadFile';
export { writeFileLocal, type WriteFileLocalResult } from './writeFileLocal';

export const uploadFiles = (files: File[]) => (dispatch: Dispatch) => {
  dispatch({
    payload: files,
    type: UPLOAD_LIST,
  });
};
const isNotDownloadable = (content: string): boolean => /^text/.test(content); //Links also start with text/

export type {
  NextUploadProps,
  UploadTerminalFailureInfo,
} from './nextUploadProps';

export const nextUpload =
  ({
    record,
    files,
    n,
    token,
    offline,
    errorReporter,
    uploadType,
    cb,
    onTerminalFailure,
    pendingUploadIdToClearOnSuccess,
    pendingRestore,
    getImportExportBusy,
    projectId = '',
  }: NextUploadProps) =>
  (dispatch: Dispatch) => {
    dispatch({ payload: n, type: UPLOAD_ITEM_PENDING });
    // We don't put general resources into the retry queue. They are a multi-step job the user must do in one go
    const queueForRetry =
      uploadType !== UploadType.ProjectResource ||
      Boolean(pendingUploadIdToClearOnSuccess);
    // statusNum: as completeCB's; nextUpload's own refusals use the HTTP
    // status the server would give, so a drain classifies them alike.
    const sendError = (n: number, message: string, statusNum?: number) => {
      dispatch({
        payload: { current: n, error: message },
        type: UPLOAD_ITEM_FAILED,
      });
      if (cb) cb(n, false, undefined, message, statusNum);
    };
    const { name, size, type } = files[n] as File;
    const isDownloadable = !isNotDownloadable(type);

    const acceptExtPat =
      /\.wav$|\.mp3$|\.m4a$|\.ogg$|\.webm$|\.pdf$|\.png$|\.jpg$/i;
    if (
      isDownloadable &&
      !acceptExtPat.test(record.originalFile.split('?')[0] || '')
    ) {
      sendError(n, `${name}:unsupported`, UNSUPPORTED_UPLOAD_STATUS);
      return;
    }
    if (size > typeLimit(uploadType) * 1000000) {
      sendError(
        n,
        `${name}:toobig:${(size / 1000000).toFixed(2)}`,
        TOO_BIG_UPLOAD_STATUS
      );
      return;
    }
    if (offline) {
      if (!isDownloadable) {
        if (cb) cb(n, true, { ...record });
      } else {
        void (async () => {
          try {
            const w = await writeFileLocal(files[n] as File);
            if (cb) cb(n, true, { ...record, audioUrl: w.relativeMediaPath });
          } catch (err: unknown) {
            logError(
              Severity.error,
              errorReporter,
              infoMsg(err as Error, `local write failed: ${name}`)
            );
            sendError(n, `${name} failed local write`);
          }
        })();
      }
      return;
    }
    const pendingIdentity = (): PendingUploadIdentity => {
      const pendingRec = record as PendingUploadMediaRecord;
      return {
        planId: pendingRec.planId,
        passageId: pendingRec.passageId,
        artifactTypeId: pendingRec.artifactTypeId,
        originalFile: pendingRec.originalFile,
      };
    };

    const completeCB = async (
      success: boolean,
      data: MediaFileAttributes | undefined,
      statusNum: number | undefined,
      statusText: string,
      s3Put = false
    ): Promise<void> => {
      if (success) {
        dispatch({ payload: n, type: UPLOAD_ITEM_SUCCEEDED });
        // Online now: send kept-row deletes an earlier Dismiss couldn't
        // (TT-7907). Not awaited; it reports its own failures and never rejects.
        void flushKeptRowDeletes(token);
        // Await secondary restore / afterUpload before dropping the pending
        // row so a restore failure leaves Retry available (TT-7363 / PR #565).
        try {
          if (cb) await Promise.resolve(cb(n, true, data));
        } catch (err: unknown) {
          // The take stays Upload Pending for the next sync, which gets the
          // same row back and, its audio already sent, skips the PUT.
          logError(
            Severity.error,
            errorReporter,
            infoMsg(err as Error, `after upload failed: ${name}`)
          );
          return;
        }
        await take.succeeded(
          (data as { stringId?: string } | undefined)?.stringId
        );
      } else {
        // statusNum is undefined when the request never reached the server,
        // so don't render a literal "(undefined)" at the user (TT-7583).
        const message = `upload ${name}: (${statusNum ?? 'no response'}) ${statusText}`;
        dispatch({
          payload: { current: n, error: message },
          type: UPLOAD_ITEM_FAILED,
        });
        const drainStatus =
          s3Put && statusNum !== undefined
            ? s3PutDrainStatus(statusNum)
            : statusNum;
        if (cb) cb(n, false, data, message, drainStatus);
      }
    };

    // TT-7922: keep the first attempt's ISO 8601 UTC date-created. A drain or
    // Retry passes the Upload Pending snapshot back in, which carries it.
    const stamped: MediaFileAttributes = {
      ...record,
      dateCreated: record.dateCreated || (DateTime.utc().toISO() as string),
    };
    const vndRecord = toVnd(stamped);
    const ct = record.contentType as string;
    const skipUpload = isNotDownloadable(ct) || ct.includes('s3link');

    const snapshotForPending = (): PendingUploadMediaRecord => {
      const r = stamped as MediaFileAttributes & Record<string, string>;
      return JSON.parse(JSON.stringify(r)) as PendingUploadMediaRecord;
    };

    // The one place the platforms differ: where the take is kept meanwhile.
    const take: UploadTake = (isElectron ? desktopTake : webTake)({
      file: files[n] as File,
      uploadType,
      snapshot: snapshotForPending,
      identity: pendingIdentity(),
      restore: pendingRestore,
      retryId: pendingUploadIdToClearOnSuccess,
      queueForRetry,
      projectId,
      name,
      errorReporter,
    });

    // Every failure inside reports through sendError / completeCB, so the
    // promise is not awaited by the thunk's caller.
    void (async () => {
      try {
        await uploadWithLocalCopy();
      } finally {
        take.release();
      }
    })();

    async function uploadWithLocalCopy(): Promise<void> {
      if (getImportExportBusy) {
        await waitForImportExportIdle(getImportExportBusy);
      }

      let localAbsolutePath = '';
      let fileForPut = files[n] as File;

      if (!skipUpload && isDownloadable) {
        try {
          const staged = await stageFileForOnlineUpload(files[n] as File);
          localAbsolutePath = staged.absolutePath;
          fileForPut = staged.fileForUpload;
        } catch (err: unknown) {
          logError(
            Severity.error,
            errorReporter,
            infoMsg(err as Error, `local staging failed: ${name}`)
          );
          sendError(n, `${name}: local save failed`);
          return;
        }
      }

      // A project resource is never kept for a retry (queueForRetry): its
      // section resources come later, so a re-upload would be an orphan.
      // The offline id lets the server answer a retried POST with its row.
      const offlineId =
        queueForRetry && !skipUpload && isDownloadable
          ? await take.protect(localAbsolutePath)
          : undefined;

      const finalizeTerminalFailure = async (
        remoteId: number | undefined,
        postSucceeded: boolean,
        statusNum: number | undefined,
        statusText: string,
        s3Put = false
      ): Promise<void> => {
        let cloudRowDeleted = !postSucceeded || remoteId === undefined;
        let failedRemoteMediaId: number | undefined;
        const madeRow =
          postSucceeded && remoteId !== undefined && !Number.isNaN(remoteId);
        // TT-7907: with an offline id the retry gets this row back and PUTs
        // to it, so keep it. Deleting it (archiving) made the retry create a
        // new row and send the audio again. Until then the row has no audio;
        // it is recorded with the take, so dropping the take deletes it.
        const keptRow = madeRow && offlineId ? String(remoteId) : undefined;
        if (madeRow && !offlineId) {
          cloudRowDeleted = await deleteMediaAfterFailedUploadWithRetries(
            remoteId,
            token,
            errorReporter
          );
          if (!cloudRowDeleted) failedRemoteMediaId = remoteId;
        }
        if (queueForRetry) {
          const pathForQueue =
            localAbsolutePath ||
            ((files[n] as File & { path?: string }).path ?? '');
          const queuePatch = {
            localAbsolutePath: pathForQueue,
            fileSize: size,
            uploadType,
            record: snapshotForPending(),
            ...(pendingRestore ? { restore: pendingRestore } : {}),
            ...(keptRow ? { keptMediafileId: keptRow } : {}),
          };
          const pendingRecord = await take.terminalFailure(queuePatch, keptRow);
          onTerminalFailure?.({
            localAbsolutePath: pathForQueue || pendingRecord.localAbsolutePath,
            originalFileName: name,
            pendingRecord,
            cloudRowDeleted,
            failedRemoteMediaId,
          });
        }
        // Web: a take safe on this device goes back as local-only media.
        const savedOnDevice = take.savedOnDevice(
          record,
          statusNum,
          cloudRowDeleted
        );
        await completeCB(false, savedOnDevice, statusNum, statusText, s3Put);
      };

      const postBody = withOfflineId(vndRecord, offlineId);
      const posted = await postMediafileWithRetries(postBody, token, name);
      // `=== false`: the non-strict build typecheck does not narrow `!posted.ok`.
      if (posted.ok === false) {
        await finalizeTerminalFailure(
          undefined,
          false,
          posted.statusNum,
          posted.statusText
        );
        return;
      }
      dispatch({ payload: n, type: UPLOAD_ITEM_CREATED });
      const json = posted.json;

      const mediaA = json as MediaFileAttributes;
      const mediaId = (json as { id?: number }).id;

      if (skipUpload) {
        await completeCB(true, mediaA, 0, '');
        return;
      }
      // TT-7909 / TT-7904: an earlier attempt may have sent the audio to this
      // row; the server can't tell us, so the take remembers (desktop pending
      // row, web blob) and the audio isn't sent again.
      const audioSentTo = await take.audioSentTo();
      if (audioSentTo !== undefined && audioSentTo === String(mediaId)) {
        await completeCB(true, mediaA, 0, '');
        return;
      }

      let lastNum = 0;
      let lastTxt = '';
      for (let attempt = 0; attempt < UPLOAD_MAX_ATTEMPTS; attempt++) {
        try {
          const status = await uploadFile(mediaA, fileForPut, errorReporter);
          if (status.statusNum === 0) {
            await take.markAudioSent(
              mediaId === undefined ? undefined : String(mediaId)
            );
            await completeCB(true, mediaA, 0, '');
            return;
          }
          lastNum = status.statusNum;
          lastTxt = status.statusText;
        } catch (err: unknown) {
          const rej = err as UploadFileReject;
          lastNum = rej.statusNum ?? 500;
          lastTxt = rej.statusText ?? 'upload failed';
          logError(
            Severity.error,
            errorReporter,
            infoMsg(
              err instanceof Error ? err : new Error(String(err)),
              `Upload ${name} failed.`
            )
          );
        }
        if (attempt < UPLOAD_MAX_ATTEMPTS - 1) {
          await sleepMs(uploadRetryDelayMs(attempt));
        }
      }
      // S3 refusals (expired URL, slow-link timeout) clear with a new POST.
      await finalizeTerminalFailure(mediaId, true, lastNum, lastTxt, true);
    }
  };
export const uploadComplete = (): UploadMsgs => {
  return { type: UPLOAD_COMPLETE };
};
