import {
  IApiError,
  Plan,
  OfflineProject,
  VProject,
  UserD,
  IMainStrings,
} from './model';
import Coordinator, {
  ConnectionStrategy,
  RequestStrategy,
  SyncStrategy,
  LogLevel,
  EventLoggingStrategy,
} from '@orbit/coordinator';
import Bugsnag from '@bugsnag/js';
import IndexedDBSource from '@orbit/indexeddb';
import IndexedDBBucket from '@orbit/indexeddb-bucket';
import JSONAPISource from '@orbit/jsonapi';
import { Bucket } from '@orbit/core';
import Memory from '@orbit/memory';
import { ITokenContext } from './context/TokenProvider';
import { API_CONFIG, isElectron } from '../api-variable';
import {
  logError,
  infoMsg,
  Severity,
  LocalKey,
  resetUnauthorizedRetry,
  skipRemoteQueue,
  needItfSync,
  needSnapshotItf,
  clearNeedItfSync,
  mayRunStartupItf,
  recoverBackupSyncFail,
} from './utils';
import { isUnauthorized } from './utils/httpError';
import {
  queryError,
  datachangesQueryError,
  updateError,
} from './utils/orbitStrategyErrors';
import {
  BootstrapCancelled,
  bootstrapMayContinue,
  detachOrbitRemote,
  withCoordinatorLock,
} from './utils/removeOrbitRemote';
import {
  localTakeCount,
  queuedTaskCount,
} from './store/importexport/exportReconnectItf';
import {
  sendStartupItfs,
  startupItfSteps,
  webStartupItfSteps,
  type StartupItfSteps,
} from './store/importexport/startupItf';
import { restoreBackup } from './crud/restoreBackup';
import { AlertSeverity } from './hoc/SnackBar';
import { updateBackTranslationType } from './crud/updateBackTranslationType';
import { updateConsultantWorkflowStep } from './crud/updateConsultantWorkflowStep';
import { serializersSettings } from './serializers/serializersFor';
import { splitLocalOnlyOps } from './crud/localOnlyMedia';
import {
  discardUploadPendingBlob,
  settleUploadPendingFromItf,
} from './store/upload/uploadPendingBlobs';
import { serverMediafileId } from './context/webCatchUpRunner';
import { holdUploadPendingOps } from './store/upload/uploadPendingHeldOps';
import bugsnagClient from './auth/bugsnagClient';
import { requestedSchema } from './schema';
import { logLoginAnalytics } from './crud/logLoginAnalytics';
import { orbitReset } from './crud/orbitReset';
import { findRecords } from './crud/tryFindRecord';
import { RecordOperation, RecordTransform } from '@orbit/records';
import { remoteSyncOperations } from './utils/remoteSyncOperations';
import {
  gateRemoteQueue,
  hasInterruptedQueueRewrite,
  ignoreRemovedFromQueue,
  recoverItfQueueRewrite,
  replayQueueToEmpty,
} from './utils/remoteQueueHold';
type StategyError = (...args: unknown[]) => unknown;

/** TT-7904: a desktop start is replaying the queue before it sends a due
 * snapshot ITF; see remoteSyncOperations' `deviceCopyNewer`. Stays set if the
 * replay stops, as the snapshot is then still due. */
let snapshotWaitsForReplay = false;

const addRemoteLinkStrategies = (coordinator: Coordinator) => {
  if (!coordinator.strategyNames.includes('remote-request'))
    coordinator.addStrategy(
      new RequestStrategy({
        name: 'remote-request',
        source: 'memory',
        on: 'beforeQuery',
        target: 'remote',
        action: 'query',
        blocking: false,
      })
    );
  if (!coordinator.strategyNames.includes('remote-update'))
    coordinator.addStrategy(
      new RequestStrategy({
        name: 'remote-update',
        source: 'memory',
        on: 'beforeUpdate',
        target: 'remote',
        // Web offline recordings: local-only mediafiles stay on this device
        // until the Upload Pending drain creates them (see localOnlyMedia).
        action: function (this: RequestStrategy, ...args: unknown[]) {
          const [transform, ...rest] = args as [RecordTransform, ...unknown[]];
          const { toSend, removedLocalOnly, held } = splitLocalOnlyOps(
            this.source as Memory,
            transform
          );
          for (const key of removedLocalOnly) {
            // The take was cleared before it ever reached the server.
            void discardUploadPendingBlob(key).catch((err: unknown) =>
              logError(
                Severity.error,
                bugsnagClient,
                infoMsg(err as Error, `discard local-only take ${key}`)
              )
            );
          }
          // Replayed once the take is on the server (completePendingUploadRetry,
          // or processDataChanges when the pull adopts it).
          const byTake = new Map<string, RecordOperation[]>();
          for (const { take, op } of held)
            byTake.set(take, [...(byTake.get(take) ?? []), op]);
          for (const [take, ops] of byTake) {
            void holdUploadPendingOps(take, ops).catch((err: unknown) =>
              logError(
                Severity.error,
                bugsnagClient,
                infoMsg(err as Error, `hold changes to offline take ${take}`)
              )
            );
          }
          if (!toSend) return;
          return (this.target as JSONAPISource).update(toSend, ...(rest as []));
        } as unknown as 'update',
        // TT-7913: a task removed when a confirmed ITF carried it is no error.
        catch: ignoreRemovedFromQueue,
        blocking: false,
      })
    );
  if (!coordinator.strategyNames.includes('remote-sync'))
    coordinator.addStrategy(
      // A SyncStrategy (remote 'transform' → memory.sync) with a custom action
      // that skips response data older than writes still queued; see
      // remoteSyncOperations. SyncStrategyOptions' typings don't expose
      // `action`, hence the base class.
      new ConnectionStrategy({
        name: 'remote-sync',
        source: 'remote',
        target: 'memory',
        on: 'transform',
        blocking: true,
        action: function (this: ConnectionStrategy, ...args: unknown[]) {
          // Safe casts: Orbit calls a 'transform' listener with the
          // transform first, and this strategy is only registered with the
          // JSON:API 'remote' source and the 'memory' target.
          const transform = args[0] as RecordTransform;
          const remote = this.source as JSONAPISource;
          const operations = remoteSyncOperations(
            transform.operations,
            remote.requestQueue.entries,
            { deviceCopyNewer: snapshotWaitsForReplay }
          );
          if (operations.length === 0) return undefined;
          return (this.target as Memory).sync({ ...transform, operations });
        },
      })
    );
};

interface SourcesReturn {
  /** TT-7913: change report of the startup queue ITF, when it lists changes. */
  syncReport?: string;
  goRemote: boolean;
}

// Module-level reentrancy guard: two Sources() runs must never overlap. Each
// call deactivates/reactivates the coordinator and recreates the remote source;
// overlapping runs race on coordinator.deactivate() and can close the backup
// IndexedDB under an in-flight memory->backup sync ("IndexedDB database is not
// yet open"), which hangs the loading screen. A spurious second call (e.g. a
// /loading remount firing fetchOrbitData again) now reuses the in-flight
// promise instead of tearing the coordinator down under the first run. The
// guard clears on completion so the next sequential login still runs fresh.
// Mirrors restoreBackup's restorePromise pattern.
let sourcesPromise: Promise<SourcesReturn> | null = null;

const sourcesImpl = async (
  coordinator: Coordinator,
  tokenCtx: ITokenContext,
  fingerprint: string,
  errorReporter: typeof Bugsnag | undefined,
  setUser: (id: string) => void,
  setProjectsLoaded: (value: string[]) => void,
  orbitError: (ex: IApiError) => void,
  setOrbitRetries: (r: number) => void,
  getOfflineProject: (plan: Plan | VProject | string) => OfflineProject,
  offlineSetup: () => Promise<void>,
  showMessage: (msg: string | React.JSX.Element, alert?: AlertSeverity) => void,
  forceDataChanges: () => Promise<void>,
  getStrings: () => IMainStrings
): Promise<SourcesReturn> => {
  const memory = coordinator?.getSource('memory') as Memory;
  const backup = coordinator?.getSource('backup') as IndexedDBSource;
  const tokenState = tokenCtx?.state ?? {
    accessToken: null,
    profile: undefined,
  };
  const tokData = tokenState.profile || { sub: '' };
  const userToken = localStorage.getItem(LocalKey.authId);
  if (tokData.sub !== '') {
    localStorage.setItem(LocalKey.authId, tokData.sub || '');
  }

  const bucket = new IndexedDBBucket({
    namespace:
      'transcriber-' + (tokData.sub || '').replaceAll('|', '-') + '-bucket',
  }) as Bucket;

  //set up strategies
  // Update indexedDb when memory updated
  if (!coordinator.strategyNames.includes('sync-backup'))
    coordinator.addStrategy(
      new SyncStrategy({
        name: 'sync-backup',
        source: 'memory',
        target: 'backup',
        blocking: true,
        // deactivate() can close IndexedDB under an in-flight backup sync.
        catch: (error) => recoverBackupSyncFail(backup, error),
      })
    );
  if (!coordinator.strategyNames.includes('logging'))
    coordinator.addStrategy(new EventLoggingStrategy({ name: 'logging' }));

  let remote: JSONAPISource = {} as JSONAPISource;
  let datachangeremote: JSONAPISource = {} as JSONAPISource;

  const offline = !tokenState.accessToken;
  /** The startup ITF step runs (and holds the queue until it decides): on
   *  desktop after an offline session, on web at every online start. */
  const startupItfMayRun = () =>
    mayRunStartupItf({ isElectron, offline, needItf: needItfSync() });
  // A fresh coordinator has no remote yet. Until this login installs one,
  // cancel only when logout has cleared the session. After that, also require
  // the remote sync strategies — the local `remote` object can still answer
  // queries after logout detaches it.
  let remoteInstalled = false;
  const ensureOnline = () => {
    if (offline) return;
    if (
      !bootstrapMayContinue(
        coordinator,
        localStorage.getItem(LocalKey.loggedIn) === 'true',
        remoteInstalled
      )
    ) {
      throw new BootstrapCancelled();
    }
  };

  if (!offline) {
    resetUnauthorizedRetry();
    // RestoreBackupOnMount may still be pulling IndexedDB. Finish that before
    // deactivate() closes the backup DB ("IndexedDB database is not yet open").
    // Logout waits for this same restore before its own deactivate. A failed
    // restore rejects instead of looking like an empty backup.
    if (isElectron) {
      await restoreBackup(coordinator);
    }
    ensureOnline();
    // Lock only while the coordinator is torn down and the remote sources are
    // swapped. Remote queries and ITF export stay outside so logout can proceed.
    await withCoordinatorLock(async () => {
      if (coordinator.sourceNames.includes('remote')) {
        await detachOrbitRemote(coordinator, false);
      }
      if (coordinator.activated) {
        await coordinator.deactivate();
      }
      // TT-7913: the app closed while a confirmed ITF's tasks were being
      // removed. The queue must not send until that is finished below, or it
      // would send tasks the ITF already carried.
      const rewriteCutShort = await hasInterruptedQueueRewrite(
        bucket,
        'remote-requests'
      );
      remote = new JSONAPISource({
        // TT-7913: a desktop start that may send a queue-built ITF keeps the
        // persisted queue from sending until that is done (see below).
        requestQueueSettings: {
          autoProcess: !startupItfMayRun() && !rewriteCutShort,
        },
        schema: memory?.schema,
        keyMap: memory?.keyMap,
        // Persist the request queue on web too, so edits held while offline
        // survive a reload and are sent in order when back online.
        bucket,
        name: 'remote',
        namespace: 'api',
        host: API_CONFIG.host,
        serializerSettingsFor: serializersSettings(),
        defaultFetchSettings: {
          headers: {
            Authorization: 'Bearer ' + (tokenState.accessToken || ''),
            'X-FP': fingerprint,
          },
          timeout: 100000,
        },
        defaultTransformOptions: {
          useRemoteId: true,
        },
      });
      // TT-7904: a hold also stops a replay already running.
      gateRemoteQueue(remote.requestQueue);
      try {
        await remote.activated;
      } catch (ex) {
        if (isUnauthorized(ex)) {
          await skipRemoteQueue(remote);
        }
      }
      if (rewriteCutShort) {
        await recoverItfQueueRewrite(remote);
        remote.requestQueue.autoProcess = !startupItfMayRun();
      }
      if (!coordinator.sourceNames.includes('remote')) {
        coordinator.addSource(remote);
      }

      // Trap error querying data (token expired or offline)
      if (!coordinator.strategyNames.includes('remote-query-fail'))
        coordinator.addStrategy(
          new RequestStrategy({
            name: 'remote-query-fail',

            source: 'remote',
            on: 'queryFail',
            action: queryError({
              tokenCtx,
              orbitError,
              coordinator,
              fingerprint,
              setOrbitRetries,
            }) as unknown as StategyError,
            blocking: true,
          })
        );
      if (!coordinator.strategyNames.includes('remote-update-fail'))
        coordinator.addStrategy(
          new RequestStrategy({
            name: 'remote-update-fail',

            source: 'remote',
            on: 'updateFail',
            action: updateError({
              tokenCtx,
              orbitError,
              setOrbitRetries,
              showMessage,
              memory,
              coordinator,
              fingerprint,
              errorReporter,
              getStrings,
            }) as unknown as StategyError,
            blocking: true,
          })
        );
      addRemoteLinkStrategies(coordinator);

      datachangeremote = coordinator.sourceNames.includes('datachanges')
        ? (coordinator?.getSource('datachanges') as JSONAPISource)
        : new JSONAPISource({
            schema: memory?.schema,
            keyMap: memory?.keyMap,
            bucket: new IndexedDBBucket({
              namespace:
                'datachanges-' +
                (tokData.sub || '').replaceAll('|', '-') +
                '-bucket',
            }),
            name: 'datachanges',
            namespace: 'api',
            host: API_CONFIG.host,
            serializerSettingsFor: serializersSettings(),
            defaultFetchSettings: {
              headers: {
                Authorization: 'Bearer ' + (tokenState.accessToken || ''),
                'X-FP': fingerprint,
              },
              timeout: 100000,
            },
            defaultTransformOptions: {
              useRemoteId: true,
            },
          });
      if (!coordinator.sourceNames.includes('datachanges')) {
        coordinator.addSource(datachangeremote);
      }
      if (!coordinator.strategyNames.includes('datachanges-query-fail'))
        coordinator.addStrategy(
          new RequestStrategy({
            name: 'datachanges-query-fail',
            source: 'datachanges',
            on: 'queryFail',
            action: datachangesQueryError({
              tokenCtx,
              orbitError,
              coordinator,
              fingerprint,
              setOrbitRetries,
            }) as unknown as StategyError,
            blocking: true,
          })
        );
    });
    remoteInstalled = true;
    ensureOnline();
  } //!offline
  let goRemote =
    !offline &&
    (userToken !== tokData.sub || localStorage.getItem('inviteId') !== null);
  if (!goRemote) {
    console.log('using backup');
    if (!isElectron) {
      //already did this if electron...
      setProjectsLoaded(await restoreBackup(coordinator));
      const recs = findRecords(memory, 'role');
      if (recs.length === 0) {
        //orbitError(orbitInfo(null, 'Indexed DB corrupt or missing.'));
        goRemote = true;
      }
    }
    //get v4 data
    if (requestedSchema > 3) {
      if (offline) {
        await offlineSetup();
      }
    }
  }

  ensureOnline();
  await withCoordinatorLock(async () => {
    if (!coordinator.activated)
      await coordinator.activate({ logLevel: LogLevel.Warnings });
    if (typeof backup?.cache?.openDB === 'function') {
      await backup.cache.openDB();
    }
  });
  ensureOnline();

  console.log('Coordinator will log warnings');

  let syncReport: string | undefined;
  let pullAfterItf = false;
  /** Upload Pending takes a confirmed startup ITF carried (web). */
  let itfTakes: string[] = [];
  /** TT-7904: a due snapshot waits for queued edits no ITF could carry. */
  let snapshotDeferred = false;
  /** Sends the startup ITFs the steps name; see sendStartupItfs. */
  const sendStartupSteps = async (steps: StartupItfSteps) => {
    const sent = await sendStartupItfs({
      remote,
      memory,
      backup,
      getOfflineProject,
      token: tokenState.accessToken,
      errorReporter,
      steps,
    });
    syncReport = sent.report ?? syncReport;
    pullAfterItf = pullAfterItf || sent.sent;
    itfTakes = [...itfTakes, ...(sent.uploadPendingKeys ?? [])];
    snapshotDeferred = sent.snapshotDeferred ?? false;
    if (snapshotDeferred) snapshotWaitsForReplay = true;
  };
  if (!offline && isElectron) {
    // Go Online clears authId so goRemote is usually true; that skips the
    // !goRemote restore path, while RestoreBackupOnMount is still racing.
    // ITFSYNC filters projects by offlineproject in memory — await the same
    // restorePromise so those records are present.
    setProjectsLoaded(await restoreBackup(coordinator));
    // Only pack/send an ITF after a real offline session. A normal online
    // Electron start used to run ITFSYNC whenever restore found
    // offlineAvailable projects with dateUpdated > snapshotDate (including
    // ordinary online edits since the last data-changes poll).
    if (startupItfMayRun()) {
      // TT-7913: N+ queued edits go in a queue ITF, offline mode's in the
      // snapshot ITF, as one run; each clears only once the server confirms
      // it. Below N the queue replays per item. See docs/offline-sync.md.
      const steps = startupItfSteps({
        queued: await queuedTaskCount(remote),
        takes: await localTakeCount(memory),
        snapshotDue: needSnapshotItf(),
      });
      if (!steps.queue && !steps.snapshot) clearNeedItfSync();
      await sendStartupSteps(steps);
    }
  } else if (!offline && !goRemote && startupItfMayRun()) {
    // TT-7904: a backlog (queued edits plus local takes) of N or more goes in
    // the catch-up ITF before the queue sends; below N it replays per item.
    // goRemote skipped the backup restore, so it has no memory for an ITF.
    await sendStartupSteps(
      webStartupItfSteps({
        queued: await queuedTaskCount(remote),
        takes: await localTakeCount(memory),
      })
    );
  }
  ensureOnline();
  /* set the user from the token - must be done after the backup is loaded and after changes to offline are recorded */
  if (!offline) {
    console.log(`Activating remote for user: ${tokData.sub}`);
    // The saved queue holds offline edits that must be sent, in order; never
    // skip a task here (TT-7905). The startup ITF above already cleared the
    // tasks it carried (TT-7913 / TT-7904).
    if (remote.requestQueue) remote.requestQueue.autoProcess = true;
    await remote.activated;
    console.log(`Activated remote for user: ${tokData.sub}`);
    let uRecs = (await remote.query((q) =>
      q.findRecords('user').filter({ attribute: 'auth0Id', value: tokData.sub })
    )) as UserD[];
    console.log(`has user rec: ${tokData.sub}`);
    if (!Array.isArray(uRecs)) uRecs = [uRecs];
    ensureOnline();
    const user = uRecs[0] as UserD;
    localStorage.setItem(LocalKey.userId, user.id);
    localStorage.setItem(LocalKey.onlineUserId, user.id);
    if (errorReporter && localStorage.getItem(LocalKey.connected) !== 'false')
      Bugsnag.setUser(user.keys?.remoteId ?? user.id);
    if (remote.requestQueue?.length > 0) {
      console.log(
        'Remote request queue is not empty',
        remote.requestQueue?.length
      );
      await orbitReset(remote, setOrbitRetries);
    }
    // TT-7904: the snapshot also holds the edits just replayed per item, so
    // it goes only once they are all on the server (offline-sync-rules C1,
    // C3); a replay that stops leaves it due for the next start.
    if (snapshotDeferred) {
      if (await replayQueueToEmpty(remote.requestQueue)) {
        await sendStartupSteps({ queue: false, snapshot: true });
        snapshotWaitsForReplay = false;
      } else
        logError(
          Severity.info,
          errorReporter,
          'startup snapshot ITF waits: the queue replay stopped'
        );
    }
    // TT-7913: the startup ITF's rows come down now, so a record made
    // offline takes over its server copy before the user sees it.
    if (
      pullAfterItf ||
      Date.now() - new Date(user.attributes.dateUpdated).getTime() <= 60000
    ) {
      console.log(`Forcing data changes`);
      await forceDataChanges();
      console.log(`Forcing complete`);
    }
    // TT-7904: the pull brought the rows of the takes the web ITF carried, so
    // they settle Cloud-backed now, before a project opens and its Upload
    // Pending drain could send them a second time.
    if (itfTakes.length > 0) {
      try {
        await settleUploadPendingFromItf(itfTakes, (key) =>
          serverMediafileId(memory, key)
        );
      } catch (err: unknown) {
        logError(
          Severity.error,
          errorReporter,
          infoMsg(err as Error, 'Settle startup ITF takes failed: ')
        );
      }
    }
    await logLoginAnalytics(tokenState.accessToken, errorReporter);
  }
  const user = localStorage.getItem(LocalKey.userId) as string;
  setUser(user);
  if (requestedSchema > 4) {
    console.log(`Updating translation type`);
    await updateBackTranslationType(
      memory,
      tokenState.accessToken || '',
      user,
      errorReporter,
      offlineSetup
    );
  }
  if (requestedSchema > 5) {
    const token = tokenState.accessToken || null;
    console.log(`Updating consultant workflow step`);
    await updateConsultantWorkflowStep(token, memory, user);
  }
  if (
    !offline &&
    !bootstrapMayContinue(
      coordinator,
      localStorage.getItem(LocalKey.loggedIn) === 'true',
      remoteInstalled
    )
  ) {
    setUser('');
    throw new BootstrapCancelled();
  }
  // TT-7913: the startup ITFs go from here now; ImportTab shows the report.
  return { syncReport, goRemote };
};

export const Sources = (
  ...args: Parameters<typeof sourcesImpl>
): Promise<SourcesReturn> => {
  if (sourcesPromise) return sourcesPromise; // dedupe concurrent invocations
  sourcesPromise = sourcesImpl(...args).finally(() => {
    sourcesPromise = null; // allow the next (sequential) login to run fresh
  });
  return sourcesPromise;
};
