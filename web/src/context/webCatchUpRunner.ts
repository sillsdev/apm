import type IndexedDBSource from '@orbit/indexeddb';
import type Memory from '@orbit/memory';
import type { RecordKeyMap } from '@orbit/records';
import { DateTime } from 'luxon';
import type bugsnagClient from '../auth/bugsnagClient';
import type { OfflineProject, Plan, VProject } from '../model';
import { hasChangeReport } from '../components/shouldStartItfSyncUpload';
import { offlineIdOf } from '../crud/offlineIdCopy';
import { exportReconnectItf } from '../store/importexport/reconnectItf';
import {
  settleUploadPendingFromItf,
  uploadPendingBlobCountForProjects,
} from '../store/upload/uploadPendingBlobs';
import type { ItfReconnectRunner } from '../utils/itfReconnect';
import { LocalKey, localUserKey } from '../utils/localUserKey';
import { createWebCatchUp } from '../utils/webCatchUp';

/** What the web runner reads from the provider when it runs. */
export interface WebCatchUpEnv {
  memory: Memory;
  backup: IndexedDBSource | undefined;
  getOfflineProject: (plan: Plan | VProject | string) => OfflineProject;
  errorReporter: typeof bugsnagClient;
  /** Data-changes pull (forceDataChanges). */
  pull: () => Promise<void>;
}

type MemoryLookup = Pick<Memory, 'cache'> & { keyMap?: RecordKeyMap };

/**
 * The last successful data-changes time. A web ITF holds what changed after
 * it: each project's snapshotDate is the first load on web, far too early.
 */
export const lastDataChangesTime = (): DateTime | undefined => {
  const iso = localStorage.getItem(localUserKey(LocalKey.time));
  if (!iso) return undefined;
  const time = DateTime.fromISO(iso);
  return time.isValid ? time : undefined;
};

/**
 * Server id of the mediafile a take (Upload Pending key) became, once the
 * pull has brought the row carrying the key as its offlineId.
 */
export const serverMediafileId = (
  memory: MemoryLookup,
  key: string
): string | undefined => {
  for (const mf of memory.cache.getRecordsSync('mediafile')) {
    if (offlineIdOf(mf) !== key) continue;
    const remoteId = memory.keyMap?.idToKey('mediafile', 'remoteId', mf.id);
    if (remoteId) return remoteId;
  }
  return undefined;
};

type WebRunnerParts = Required<
  Pick<
    ItfReconnectRunner,
    'checkDue' | 'settleImport' | 'exportItf' | 'afterSent'
  >
>;

/**
 * TT-7913: the web parts of the reconnect ITF runner. The desktop runner
 * supplies the rest (upload, replay, busy, errors). The ITF comes from
 * exportReconnectItf, cut off (while it is the snapshot export) at the
 * data-changes time read when the run starts.
 */
export function webCatchUpRunnerParts({
  env,
  showReport,
}: {
  env: () => WebCatchUpEnv;
  showReport: (report: string) => void;
}): WebRunnerParts {
  let since: DateTime | undefined;
  const catchUp = createWebCatchUp({
    countUploadPending: () =>
      uploadPendingBlobCountForProjects(
        new Set(
          env()
            .memory.cache.getRecordsSync('project')
            .map((p) => p.id)
        )
      ),
    pull: () => env().pull(),
    settleUploadPending: (keys) => {
      const { memory } = env();
      return settleUploadPendingFromItf(keys, (key) =>
        serverMediafileId(memory, key)
      );
    },
    showReport: (report) => {
      if (report !== undefined && hasChangeReport(report)) showReport(report);
    },
  });
  return {
    checkDue: (remote) => {
      // Read now, before any await: a data-changes pass finishing during the
      // run moves the time past the offline edits.
      since = lastDataChangesTime();
      return catchUp.checkDue(remote);
    },
    settleImport: catchUp.settleImport,
    exportItf: (remote) => {
      const { memory, backup, getOfflineProject, errorReporter } = env();
      return exportReconnectItf({
        remote,
        memory,
        backup,
        getOfflineProject,
        errorReporter,
        since,
      });
    },
    // settleImport already pulled, before the takes were settled.
    afterSent: async () => undefined,
  };
}
