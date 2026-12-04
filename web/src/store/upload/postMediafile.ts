import Axios, { AxiosError } from 'axios';
import { API_CONFIG } from '../../../api-variable';
import { MediaUpload } from './types';
import { fromVnd } from './mediaUploadVnd';
import {
  sleepMs,
  uploadRetryDelayMs,
  UPLOAD_MAX_ATTEMPTS,
  isRetryableUploadStatus,
} from './uploadRetry';

export type PostMediafileResult =
  | { ok: true; json: unknown }
  | { ok: false; statusNum: number | undefined; statusText: string };

/**
 * POST the mediafile row, retrying network failures and retryable statuses.
 * statusNum is undefined when the server was never reached.
 */
export const postMediafileWithRetries = async (
  body: MediaUpload,
  token: string,
  name: string
): Promise<PostMediafileResult> => {
  for (let attempt = 0; attempt < UPLOAD_MAX_ATTEMPTS; attempt++) {
    try {
      const response = await Axios.post(
        API_CONFIG.host + '/api/mediafiles',
        body,
        {
          // No X-FP on purpose (TT-7907): the row's origin is then "noFP",
          // so the data-changes pull (?origin=<fingerprint>) still brings
          // it back to this device and DeleteLocalCopy can remove the
          // local copy if the drain's own removal did not run. Adding
          // X-FP here would leave only that immediate removal.
          headers: {
            'Content-Type': 'application/vnd.api+json',
            Authorization: 'Bearer ' + token,
          },
        }
      );
      return { ok: true, json: fromVnd(response.data) };
    } catch (err) {
      const ax = err as AxiosError;
      const st = ax.response?.status;
      if (!isRetryableUploadStatus(st)) {
        return {
          ok: false,
          statusNum: st,
          statusText: `Upload ${name} failed: ${ax.message}`,
        };
      }
      // Offline the retries can't succeed; the Upload Pending drain sends
      // it when connectivity returns, so don't keep the user waiting.
      if (attempt < UPLOAD_MAX_ATTEMPTS - 1 && navigator.onLine !== false) {
        await sleepMs(uploadRetryDelayMs(attempt));
        continue;
      }
      // we get here after the last try. Undefined status means we never
      // reached the server
      return {
        ok: false,
        statusNum: st,
        statusText: st
          ? `Upload ${name} failed.`
          : `Upload ${name} failed: network error`,
      };
    }
  }
  return { ok: false, statusNum: 500, statusText: `Upload ${name} failed.` };
};
