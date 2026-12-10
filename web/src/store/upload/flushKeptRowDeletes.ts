import Axios, { type AxiosError } from 'axios';
import { API_CONFIG } from '../../../api-variable';
import bugsnagClient from '../../auth/bugsnagClient';
import { logError, Severity } from '../../utils/logErrorService';
import { pendingKeptRowDeletes, saveKeptRowDeletes } from './keptCloudRows';

/** Statuses meaning the row is already gone. */
const GONE = new Set([404, 410]);
/** Client statuses a later attempt can get past. */
const SEND_AGAIN = new Set([401, 408, 429]);

/** Whether a failed delete should stay queued for a later flush. */
const keepAfterFailure = (status: number | undefined): boolean =>
  status === undefined || status >= 500 || SEND_AGAIN.has(status);

/**
 * Sends every queued kept-row delete. One the server confirms, or that finds
 * the row already gone, leaves the queue; one that couldn't get through stays
 * for the next flush. Any other refusal (e.g. 403) can never succeed, so it is
 * reported and dropped rather than retried forever.
 */
export const flushKeptRowDeletes = async (token: string): Promise<void> => {
  if (!token) return;
  const done: string[] = [];
  for (const id of pendingKeptRowDeletes()) {
    try {
      await Axios.delete(`${API_CONFIG.host}/api/mediafiles/${id}`, {
        headers: { Authorization: 'Bearer ' + token },
      });
      done.push(id);
    } catch (err: unknown) {
      const status = (err as AxiosError).response?.status;
      if (status !== undefined && GONE.has(status)) {
        done.push(id);
      } else if (keepAfterFailure(status)) {
        // Expected while offline; it is sent again on the next flush.
        logError(
          Severity.info,
          bugsnagClient,
          `kept cloud row ${id} delete deferred (${status ?? 'no response'})`
        );
      } else {
        logError(
          Severity.error,
          bugsnagClient,
          `kept cloud row ${id} delete refused (${status}); row left on server`
        );
        done.push(id);
      }
    }
  }
  if (done.length === 0) return;
  // Re-read: a delete may have been queued while these were in flight.
  saveKeptRowDeletes(
    pendingKeptRowDeletes().filter((id) => !done.includes(id))
  );
};
