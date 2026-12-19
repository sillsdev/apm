import type IndexedDBSource from '@orbit/indexeddb';
import type JSONAPISource from '@orbit/jsonapi';
import type Memory from '@orbit/memory';
import type bugsnagClient from '../../auth/bugsnagClient';
import { hasChangeReport } from '../../components/shouldStartItfSyncUpload';
import type { OfflineProject, Plan, VProject } from '../../model';
import { isCatchUpBacklog } from '../../utils/catchUpThreshold';
import { infoMsg } from '../../utils/infoMsg';
import { holdRemoteQueue } from '../../utils/remoteQueueHold';
import {
  trackItfRun,
  unlessCancelled,
  type ItfRunOutcome,
} from '../../utils/itfReconnectRun';
import logError, { Severity } from '../../utils/logErrorService';
import { markItfImported } from '../../utils/needItfSync';
import { forgetOfflineDeletes } from '../../utils/offlineDeletes';
import type { ItfSyncFile } from './itfSyncExport';
import { queueItf, snapshotItf } from './exportReconnectItf';
import { uploadItfSync } from './uploadItfSync';

export interface StartupItfSteps {
  /** Queued edits of a session that lost its connection: queue-built ITF. */
  queue: boolean;
  /** Edits of a manual offline-mode session: snapshot ITF. */
  snapshot: boolean;
}

/** TT-7913: desktop online start: queue ITF for a backlog of N or more (R2);
 * snapshot ITF for offline mode (an empty queue is an older flag meaning it).
 * Both go queue first, in edit order. A due snapshot also carries the edits
 * still queued, so then the queue goes as an ITF at any size (TT-7904,
 * offline-sync-rules C1, C3). See docs/offline-sync.md */
export const startupItfSteps = ({
  queued,
  takes,
  snapshotDue,
}: {
  queued: number;
  takes: number;
  snapshotDue: boolean;
}): StartupItfSteps => ({
  queue: queued > 0 && (snapshotDue || isCatchUpBacklog(queued + takes)),
  snapshot: queued === 0 || snapshotDue,
});

/** TT-7904: web online start, as webCatchUp's checkDue: the catch-up ITF for a
 * backlog (queued tasks plus local takes) of N or more, else per item. Web
 * has no offline-mode snapshot ITF. */
export const webStartupItfSteps = ({
  queued,
  takes,
}: {
  queued: number;
  takes: number;
}): StartupItfSteps => ({
  queue: isCatchUpBacklog(queued + takes),
  snapshot: false,
});

export interface SendStartupItfsArgs {
  remote: JSONAPISource | undefined;
  memory: Memory;
  backup: IndexedDBSource | undefined;
  getOfflineProject: (plan: Plan | VProject | string) => OfflineProject;
  token: string | null;
  errorReporter: typeof bugsnagClient;
  steps: StartupItfSteps;
}

export interface StartupItfsResult {
  /** At least one import was confirmed: pull data changes. */
  sent: boolean;
  /** Both imports' change reports in one, when it lists changes. */
  report?: string;
  /** TT-7904: Upload Pending takes the confirmed imports carried; web settles
   * them when the pull brings their server rows (settleUploadPendingFromItf) */
  uploadPendingKeys?: string[];
  /** TT-7904: the snapshot was not sent because queued edits no ITF could
   * carry are left. Send it once their per-item replay empties the queue;
   * until then it stays due. */
  snapshotDeferred?: boolean;
}

const reportRows = (report: string | undefined): unknown[] => {
  if (!report || !hasChangeReport(report)) return [];
  const rows: unknown = JSON.parse(report);
  return Array.isArray(rows) ? rows : [];
};

const isQueueEmpty = (remote: JSONAPISource | undefined) =>
  (remote?.requestQueue?.length ?? 0) === 0;

/** TT-7913: sent from Sources before the held queue's next query, so it can't
 * wait for ImportTab. Flags clear only on server confirmation; a cancel or
 * failure keeps the rest (TT-7911). Never rejects. See docs/offline-sync.md */
export async function sendStartupItfs({
  remote,
  memory,
  backup,
  getOfflineProject,
  token,
  errorReporter,
  steps,
}: SendStartupItfsArgs): Promise<StartupItfsResult> {
  const kinds = (['queue', 'snapshot'] as const).filter((k) => steps[k]);
  if (kinds.length === 0) return { sent: false };
  const exportOf = (kind: (typeof kinds)[number]) =>
    kind === 'queue'
      ? queueItf({ remote, memory })
      : snapshotItf({
          remote,
          memory,
          backup,
          getOfflineProject,
          errorReporter,
        });
  const release = holdRemoteQueue(remote);
  try {
    return await trackItfRun(async ({ signal, step }) => {
      const rows: unknown[] = [];
      const takes: string[] = [];
      let sent = false;
      const result = (): StartupItfsResult => ({
        sent,
        report: rows.length > 0 ? JSON.stringify(rows) : undefined,
        uploadPendingKeys: takes.length > 0 ? takes : undefined,
      });
      const span = 100 / kinds.length;
      for (const [index, kind] of kinds.entries()) {
        const base = index * span;
        try {
          step('exporting', base);
          const file: ItfSyncFile | undefined = await unlessCancelled(
            exportOf(kind),
            signal
          );
          if (!file) {
            // The snapshot would also carry these edits, and their replay
            // after it would send a create twice and an older edit last.
            if (kind === 'queue' && steps.snapshot && !isQueueEmpty(remote))
              return {
                value: { ...result(), snapshotDeferred: true },
                outcome: sent ? 'sent' : 'idle',
              };
            continue;
          }
          step('uploading', base + span * 0.1);
          const report = await unlessCancelled(
            uploadItfSync({
              file,
              token,
              errorReporter,
              signal,
              onApplying: () => step('applying', base + span * 0.6),
            }),
            signal
          );
          await markItfImported(remote, file);
          // TT-7904: a snapshot ITF's offline-mode deletes were sent.
          forgetOfflineDeletes(file.offlineDeletes);
          sent = true;
          rows.push(...reportRows(report));
          takes.push(...(file.uploadPendingKeys ?? []));
        } catch (err: unknown) {
          const outcome: ItfRunOutcome = signal.aborted
            ? 'cancelled'
            : 'failed';
          if (outcome === 'failed')
            logError(
              Severity.error,
              errorReporter,
              infoMsg(
                err instanceof Error ? err : new Error(String(err)),
                `Startup ${kind} ITF failed: `
              )
            );
          return { value: result(), outcome };
        }
      }
      return { value: result(), outcome: sent ? 'sent' : 'idle' };
    });
  } finally {
    release();
  }
}
