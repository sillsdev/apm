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
import type { ItfSyncFile } from './itfSyncExport';
import { queueItf, snapshotItf } from './exportReconnectItf';
import { uploadItfSync } from './uploadItfSync';

export interface StartupItfSteps {
  /** Queued edits of a session that lost its connection: queue-built ITF. */
  queue: boolean;
  /** Edits of a manual offline-mode session: snapshot ITF. */
  snapshot: boolean;
}

/**
 * TT-7913: which ITFs a desktop online start sends, when one is due.
 * - Queued edits (a session that lost its connection): the queue-built ITF,
 *   for a backlog (queued tasks plus local takes) of N or more (R2). Below
 *   that the queue replays per item.
 * - A manual offline-mode session (needSnapshotItf) queued nothing: its edits
 *   go in the snapshot ITF, whatever the backlog. When both happened (the
 *   connection dropped, then the user went to offline mode) both go, queue
 *   first, the order the edits were made in, so neither set is lost.
 * - An empty queue without the offline-mode flag: a flag from an older
 *   version, which meant offline mode, so the snapshot.
 */
export const startupItfSteps = ({
  queued,
  takes,
  snapshotDue,
}: {
  queued: number;
  takes: number;
  snapshotDue: boolean;
}): StartupItfSteps => ({
  queue: queued > 0 && isCatchUpBacklog(queued + takes),
  snapshot: queued === 0 || snapshotDue,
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
}

const reportRows = (report: string | undefined): unknown[] => {
  if (!report || !hasChangeReport(report)) return [];
  const rows: unknown = JSON.parse(report);
  return Array.isArray(rows) ? rows : [];
};

/**
 * TT-7913: sends the startup ITFs from Sources, before the remote sends
 * anything: the queue is held (the user query Sources sends next waits behind
 * it in the same queue, which is why this can't wait for ImportTab). They
 * show as one run in the reconnect status panel: one progress bar, the queue
 * ITF in the first half and the snapshot in the second, and one Cancel.
 *
 * Each import's own flags clear only once the server confirms it
 * (markItfImported): the tasks the queue ITF carried leave the queue, the
 * snapshot clears needSnapshotItf. A cancel (before the server applies) or a
 * failure stops the run and keeps what was not confirmed: the queue replays
 * per item with needItfSync kept (TT-7911's rule), and a snapshot not sent
 * stays due. Never rejects: each step catches its own failure.
 */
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
      let sent = false;
      const result = (): StartupItfsResult => ({
        sent,
        report: rows.length > 0 ? JSON.stringify(rows) : undefined,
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
          if (!file) continue;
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
          sent = true;
          rows.push(...reportRows(report));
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
