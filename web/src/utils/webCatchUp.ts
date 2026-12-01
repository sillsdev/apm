import type JSONAPISource from '@orbit/jsonapi';
import bugsnagClient from '../auth/bugsnagClient';
import type { ItfSyncFile } from '../store/importexport/itfSyncExport';
import { isCatchUpBacklog } from './catchUpThreshold';
import logError, { Severity } from './logErrorService';

/**
 * TT-7913 (ADR 0018): the web steps around the reconnect ITF runner
 * (itfReconnect). checkDue picks the catch-up path for a backlog of N or
 * more; after a confirmed import, settleImport pulls the server's view, marks
 * the ITF's Upload Pending takes Cloud-backed and shows the change report.
 * The queue itself is the runner's business, not these steps'.
 */
export interface WebCatchUpDeps {
  /** Local-only takes the ITF would carry; they are not in the queue. */
  countLocalTakes: () => Promise<number>;
  /** Data-changes pull (forceDataChanges). */
  pull: () => Promise<void>;
  /** Marks these Upload Pending blobs Cloud-backed (the import holds them). */
  settleUploadPending: (keys: string[]) => Promise<void>;
  /** The import's change report (ImportTab, Q11). */
  showReport: (report: string | undefined) => void;
}

const toError = (value: unknown) =>
  value instanceof Error ? value : new Error(JSON.stringify(value));

/** Reports a failed step without stopping the ones after it. */
const step = async (work: () => Promise<void>) => {
  try {
    await work();
  } catch (err: unknown) {
    logError(Severity.error, bugsnagClient, toError(err));
  }
};

export function createWebCatchUp(deps: WebCatchUpDeps) {
  return {
    /** Q7: queued edits plus the local-only takes the ITF carries ≥ N. */
    checkDue: async (remote: JSONAPISource | undefined) => {
      const queue = remote?.requestQueue;
      if (!queue) return false;
      // Before the persisted queue is reified it can report no tasks.
      await queue.reified;
      const takes = await deps.countLocalTakes();
      return isCatchUpBacklog(queue.length + takes);
    },

    /**
     * After a confirmed import. The pull comes first: a take is settled under
     * the server id its pulled row carries (offline-id).
     */
    settleImport: async (
      file: Pick<ItfSyncFile, 'uploadPendingKeys'>,
      report: string | undefined
    ) => {
      await step(deps.pull);
      await step(() => deps.settleUploadPending(file.uploadPendingKeys ?? []));
      deps.showReport(report);
    },
  };
}
