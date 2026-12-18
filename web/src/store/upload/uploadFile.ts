import Axios from 'axios';
import { API_CONFIG } from '../../../api-variable';
import { infoMsg, logError, Severity } from '../../utils';
import bugsnagClient from '../../auth/bugsnagClient';
import { MediaFileAttributes } from '../../model';
import {
  sleepMs,
  uploadPutTimeoutMs,
  uploadRetryDelayMs,
  UPLOAD_MAX_ATTEMPTS,
} from './uploadRetry';
import {
  isPutBlobBodyReject,
  putBlobBody,
  UPLOAD_FAILED_TEXT,
  type PutBlobBodyReject,
} from './putBlobBody';

export const deleteMediaAfterFailedUploadWithRetries = async (
  id: number,
  token: string,
  errorReporter: typeof bugsnagClient
): Promise<boolean> => {
  for (let attempt = 0; attempt < UPLOAD_MAX_ATTEMPTS; attempt++) {
    try {
      await Axios.delete(API_CONFIG.host + '/api/mediafiles/' + id, {
        headers: {
          Authorization: 'Bearer ' + token,
        },
      });
      return true;
    } catch (err) {
      logError(
        Severity.error,
        errorReporter,
        infoMsg(err as Error, `delete mediafile ${id} attempt ${attempt + 1}`)
      );
      if (attempt < UPLOAD_MAX_ATTEMPTS - 1) {
        await sleepMs(uploadRetryDelayMs(attempt));
      }
    }
  }
  return false;
};

export class UploadFileReject extends Error {
  statusNum: number;
  statusText: string;
  httpStatus?: number;

  constructor(statusNum: number, statusText: string, httpStatus?: number) {
    super(statusText);
    this.name = 'UploadFileReject';
    this.statusNum = statusNum;
    this.statusText = statusText;
    this.httpStatus = httpStatus;
  }
}

/** Turns a failed PUT into an UploadFileReject, reporting it the way the inline XHR did. */
const toUploadFileReject = (
  rej: PutBlobBodyReject,
  data: MediaFileAttributes,
  file: File,
  errorReporter: typeof bugsnagClient
): UploadFileReject => {
  if (rej.failure === 'http') {
    logError(
      Severity.error,
      errorReporter,
      `upload ${file.name}: (${rej.statusNum}) ${rej.statusText}`
    );
  } else if (rej.failure === 'network') {
    const host = (() => {
      try {
        return new URL(data.audioUrl).host;
      } catch {
        return 'unknown';
      }
    })();
    const statusText = [
      UPLOAD_FAILED_TEXT,
      rej.httpStatus ? `HTTP ${rej.httpStatus}` : 'network error',
      typeof navigator !== 'undefined' && !navigator.onLine
        ? 'offline'
        : undefined,
      `${file.name} (${file.size} bytes)`,
      host,
    ]
      .filter(Boolean)
      .join('; ');
    logError(
      Severity.error,
      errorReporter,
      `upload ${file.name}: ${statusText}`
    );
    return new UploadFileReject(rej.statusNum, statusText, rej.httpStatus);
  }
  // Aborts and timeouts are retried by the caller without a report.
  return new UploadFileReject(rej.statusNum, rej.statusText, rej.httpStatus);
};

export const uploadFile = async (
  data: MediaFileAttributes,
  file: File,
  errorReporter: typeof bugsnagClient
): Promise<{ statusNum: number; statusText: string }> => {
  try {
    return await putBlobBody({
      url: data.audioUrl,
      blob: file,
      contentType: data.contentType,
      timeoutMs: uploadPutTimeoutMs(file.size),
    });
  } catch (error: unknown) {
    // putBlobBody only rejects with PutBlobBodyReject; anything else is a bug.
    if (!isPutBlobBodyReject(error)) throw error;
    throw toUploadFileReject(error, data, file, errorReporter);
  }
};
