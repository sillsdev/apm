import type IndexedDBSource from '@orbit/indexeddb';
import type JSONAPISource from '@orbit/jsonapi';
import type Memory from '@orbit/memory';
import type { DateTime } from 'luxon';
import { isElectron } from '../../../api-variable';
import type bugsnagClient from '../../auth/bugsnagClient';
import type { OfflineProject, Plan, VProject } from '../../model';
import { exportItfSync, type ItfSyncFile } from './itfSyncExport';
import { exportWebItfSync } from './webItfSync';

export interface ExportReconnectItfArgs {
  /** The remote whose queued edits the ITF sends. */
  remote: JSONAPISource | undefined;
  memory: Memory;
  backup: IndexedDBSource | undefined;
  getOfflineProject: (plan: Plan | VProject | string) => OfflineProject;
  errorReporter: typeof bugsnagClient;
  /** Web: records changed after this go in (the last data-changes time). */
  since?: DateTime;
}

/**
 * TT-7911/TT-7913: the one ITF export the reconnect runner uses, web and
 * desktop. Resolves undefined when there is nothing to send.
 *
 * Today it is the snapshot export (desktop electronExport, web TT-7912), which
 * leaves `taskIds` out, so the runner clears what was queued when it ran.
 * TT-7913 part 2 points this at `buildQueueItf(...)` (queueItf.ts), which
 * builds the ITF from the queued Orbit operations of `remote` and reports
 * the task ids it carries.
 */
export async function exportReconnectItf(
  args: ExportReconnectItfArgs
): Promise<ItfSyncFile | undefined> {
  // `remote` is read by the queue-built ITF (TT-7913 part 2), not here.
  const { memory, backup, getOfflineProject, errorReporter, since } = args;
  if (isElectron)
    return exportItfSync({ memory, backup, getOfflineProject, errorReporter });
  return exportWebItfSync({ memory, backup, getOfflineProject, since });
}
