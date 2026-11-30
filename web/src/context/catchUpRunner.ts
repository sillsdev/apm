import type IndexedDBSource from '@orbit/indexeddb';
import type Memory from '@orbit/memory';
import type { RecordKeyMap } from '@orbit/records';
import { DateTime } from 'luxon';
import type { OfflineProject, Plan, VProject } from '../model';
import { hasChangeReport } from '../components/shouldStartItfSyncUpload';
import { exportWebItfSync } from '../store/importexport/webItfSync';
import {
  settleUploadPendingFromItf,
  uploadPendingBlobCountForProjects,
} from '../store/upload/uploadPendingBlobs';
import { createMemoryResolver } from '../utils/catchUpQueue';
import type { ItfReconnectRunner } from '../utils/itfReconnect';
import { LocalKey, localUserKey } from '../utils/localUserKey';
import { createCatchUpSteps } from '../utils/catchUpSteps';

/** What the web runner reads from the provider when it runs. */
export interface WebCatchUpEnv {
  memory: Memory;
  backup: IndexedDBSource | undefined;
  getOfflineProject: (plan: Plan | VProject | string) => OfflineProject;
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

/** Server id of the mediafile a take (Upload Pending key) became, once pulled. */
export const serverMediafileId = (
  memory: MemoryLookup,
  key: string
): string | undefined => {
  const pulled = createMemoryResolver(memory).resolve({
    type: 'mediafile',
    id: key,
  });
  return pulled
    ? memory.keyMap?.idToKey('mediafile', 'remoteId', pulled.id)
    : undefined;
};

type WebRunnerParts = Required<
  Pick<
    ItfReconnectRunner,
    | 'checkDue'
    | 'prepareQueue'
    | 'settleQueue'
    | 'restoreQueue'
    | 'exportItf'
    | 'afterSent'
  >
>;

/**
 * TT-7913: the web parts of the reconnect ITF runner. The desktop runner
 * supplies the rest (upload, replay, busy, errors). The ITF is the web one
 * (TT-7912), cut off at the data-changes time read when the run starts, and
 * the queue steps are catchUpSteps'.
 */
export function webCatchUpRunnerParts({
  env,
  showReport,
}: {
  env: () => WebCatchUpEnv;
  showReport: (report: string) => void;
}): WebRunnerParts {
  let since: DateTime | undefined;
  const catchUp = createCatchUpSteps({
    getResolver: () => createMemoryResolver(env().memory),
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
    prepareQueue: catchUp.prepareQueue,
    settleQueue: catchUp.settleQueue,
    restoreQueue: catchUp.restoreQueue,
    exportItf: () => {
      const { memory, backup, getOfflineProject } = env();
      return exportWebItfSync({ memory, backup, getOfflineProject, since });
    },
    // settleQueue already pulled, before the held-back edits went back in.
    afterSent: async () => undefined,
  };
}

/**
 * TT-7913: the desktop runner settles the queue with the same steps as web,
 * so an edit pointing at a record the ITF created (a section resource on a
 * resource recorded offline) waits for the pull and goes with the server
 * id. Desktop keeps its own trigger, export and report: it has no Upload
 * Pending takes, and its change report stays where TT-7911 left it.
 */
export function desktopCatchUpRunnerParts({
  env,
}: {
  env: () => Pick<WebCatchUpEnv, 'memory' | 'pull'>;
}): Required<
  Pick<ItfReconnectRunner, 'settleQueue' | 'restoreQueue' | 'afterSent'>
> {
  const catchUp = createCatchUpSteps({
    getResolver: () => createMemoryResolver(env().memory),
    countUploadPending: async () => 0,
    pull: () => env().pull(),
    settleUploadPending: async () => undefined,
    showReport: () => undefined,
  });
  return {
    settleQueue: catchUp.settleQueue,
    restoreQueue: catchUp.restoreQueue,
    // settleQueue already pulled, before the held-back edits went back in.
    afterSent: async () => undefined,
  };
}
