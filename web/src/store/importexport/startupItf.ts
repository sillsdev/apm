import type JSONAPISource from '@orbit/jsonapi';
import type Memory from '@orbit/memory';
import type bugsnagClient from '../../auth/bugsnagClient';
import { hasChangeReport } from '../../components/shouldStartItfSyncUpload';
import { infoMsg } from '../../utils/infoMsg';
import { holdRemoteQueue } from '../../utils/itfQueue';
import logError, { Severity } from '../../utils/logErrorService';
import { markItfImported } from '../../utils/needItfSync';
import { queueItf } from './reconnectItf';
import { uploadItfSync } from './uploadItfSync';

/**
 * TT-7913: which ITFs a desktop online start sends, when one is due.
 * - Queued edits (a session that lost its connection): the queue-built ITF,
 *   sent first (sendStartupQueueItf).
 * - A manual offline-mode session (needSnapshotItf) queued nothing: its edits
 *   go in the snapshot ITF that ImportTab sends next. When both happened (the
 *   connection dropped, then the user went to offline mode) both go, in the
 *   order the edits were made, so neither set is lost.
 * - An empty queue without the offline-mode flag: a flag from an older
 *   version, which meant offline mode, so the snapshot.
 */
export const startupItfSteps = ({
  queued,
  snapshotDue,
}: {
  queued: number;
  snapshotDue: boolean;
}) => ({ queue: queued > 0, snapshot: queued === 0 || snapshotDue });

export interface SendStartupQueueItfArgs {
  remote: JSONAPISource | undefined;
  memory: Memory;
  token: string | null;
  errorReporter: typeof bugsnagClient;
}

/**
 * TT-7913: a desktop online start after a session that lost its connection
 * (queued edits in the persisted remote queue). The queue-built ITF is sent
 * here, before the remote sends anything: the queue is held, and the user
 * query Sources sends next waits behind it in the same queue.
 *
 * Only once the server confirms the import do the tasks it carried leave the
 * queue (markItfImported); the rest replay per item when the hold ends. A
 * failure is reported, keeps needItfSync set and replays the whole queue
 * (TT-7911's rule). It goes before any snapshot ITF of a later offline-mode
 * session (ImportTab), the order the edits were made in.
 *
 * Resolves with the import's change report when it lists changes. Never
 * rejects.
 */
export async function sendStartupQueueItf({
  remote,
  memory,
  token,
  errorReporter,
}: SendStartupQueueItfArgs): Promise<string | undefined> {
  const release = holdRemoteQueue(remote);
  try {
    const itf = await queueItf({ remote, memory });
    if (!itf) return undefined;
    const report = await uploadItfSync({
      file: itf,
      token,
      errorReporter,
      signal: new AbortController().signal,
      onApplying: () => undefined,
    });
    await markItfImported(remote, itf);
    return report && hasChangeReport(report) ? report : undefined;
  } catch (err: unknown) {
    logError(
      Severity.error,
      errorReporter,
      infoMsg(
        err instanceof Error ? err : new Error(String(err)),
        'Startup queue ITF failed: '
      )
    );
    return undefined;
  } finally {
    release();
  }
}
