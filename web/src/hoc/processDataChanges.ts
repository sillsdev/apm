import {
  RecordTransform,
  RecordTransformBuilder,
  RecordOperation,
  UpdateRecordOperation,
  RecordIdentity,
  RecordKeyMap,
} from '@orbit/records';
import Coordinator from '@orbit/coordinator';
import Memory from '@orbit/memory';
import JSONAPISource from '@orbit/jsonapi';
import { ChangeList, DataChange } from '../model/dataChange';
import { logError, Severity } from '../utils';
import { isRetryableError } from '../utils/httpError';
import {
  AcceptInvitation,
  findRecord,
  GetUser,
  IFetchNowProps,
  related,
  remoteId,
  remoteIdGuid,
  SetUserLanguage,
} from '../crud';
import { Invitation, InvitationD, MediaFileD } from '../model';
import IndexedDBSource from '@orbit/indexeddb';
import * as actions from '../store';
import { ReplaceRelatedRecord } from '../model/baseModel';
import { pullRemoteToMemory } from '../crud/syncToMemory';
import { adoptServerCopy, offlineIdOf } from '../crud/offlineIdCopy';
import { replayUploadPendingHeldOps } from '../store/upload/uploadPendingHeldOps';
import {
  offlineProjectIdsForDeleted,
  offlineProjectsFor,
} from '../crud/offlineProjectDelete';
import { axiosGet } from '../utils/axios';
import { pullBarrierTasks } from '../utils/remoteQueueHold';
import { withoutPendingFields } from '../utils/remoteSyncOperations';

/** Returned when axios retries are exhausted — callers must stop the sync pass */
export const DATA_CHANGES_NETWORK_ABORT = -3;

export const processDataChanges = async (pdc: {
  token: string | null;
  api: string;
  params: any;
  started: number;
  coordinator: Coordinator;
  user: string;
  errorReporter: any;
  setLanguage: typeof actions.setLanguage;
  setDataChangeCount: (value: number) => void;
  fetchUrl?: (props: IFetchNowProps) => Promise<string | undefined>;
  cb?: () => void;
}) => {
  const {
    token,
    api,
    params,
    started,
    coordinator,
    user,
    errorReporter,
    setLanguage,
    setDataChangeCount,
    fetchUrl,
    cb,
  } = pdc;

  const memory = coordinator?.getSource('memory') as Memory;
  const remote = coordinator?.getSource('datachanges') as JSONAPISource;
  const backup = coordinator?.getSource('backup') as IndexedDBSource;
  const reloadOrgs = async (
    localId: string,
    reloadTheOrgs: boolean,
    reloadAll: boolean
  ) => {
    const orgmem = findRecord(memory, 'organizationmembership', localId);
    if (orgmem) {
      if (related(orgmem, 'user') === user && reloadTheOrgs) {
        await pullRemoteToMemory({ table: 'organization', memory, remote });

        const orgRemoteId = remoteId(
          'organization',
          related(orgmem, 'organization'),
          memory?.keyMap as RecordKeyMap
        );
        if (orgRemoteId) {
          const orgFilter = [
            { attribute: 'organization-id', value: orgRemoteId },
          ];
          for (const table of [
            'orgworkflowstep',
            'artifactcategory',
            'graphic',
            'organizationscheme',
            'organizationbible',
            'orgkeyterm',
            'intellectualproperty',
            'orgkeytermtarget',
          ]) {
            await pullRemoteToMemory({
              table,
              memory,
              remote,
              filter: orgFilter,
            });
          }
          for (const table of [
            'organizationschemestep',
            'orgkeytermreference',
          ]) {
            await pullRemoteToMemory({ table, memory, remote });
          }
        }
      }
      return true;
    } else {
      if (reloadAll)
        await pullRemoteToMemory({
          table: 'organizationmembership',
          memory,
          remote,
        });
      return false;
    }
  };

  const reloadProjects = async (
    localId: string,
    reloadProjects: boolean,
    reloadAll: boolean
  ) => {
    const grpmem = findRecord(memory, 'groupmembership', localId);
    if (grpmem) {
      if (related(grpmem, 'user') === user && reloadProjects) {
        for (const table of ['group', 'project', 'plan', 'groupmembership']) {
          await pullRemoteToMemory({ table, memory, remote });
        }
      }
      return true;
    } else {
      if (reloadAll)
        await pullRemoteToMemory({ table: 'groupmembership', memory, remote });
      return false;
    }
  };
  /** Pulled rows that carry an offline-id (see adoptServerCopy). */
  const pulledCopies: RecordIdentity[] = [];
  /** After every table is in, so a link to another pulled copy is pointed at
   * the local record whatever the table order. One at a time: each reads
   * what the ones before it changed. */
  const adoptPulledCopies = async () => {
    for (const pulled of pulledCopies.splice(0)) {
      const adoption = adoptServerCopy(
        memory,
        pulled,
        new RecordTransformBuilder()
      );
      if (!adoption) continue;
      const { operations, local } = adoption;
      await backup.sync(() => operations);
      await memory.sync(() => operations);
      // The server id now names the local record.
      memory.keyMap?.pushRecord(local);
      // A take sent by the drain: edits made to it while it was local-only
      // were overwritten by the server's attributes, and links to it never
      // reached the server.
      if (local.type === 'mediafile')
        await replayUploadPendingHeldOps(memory, local.id, local.id);
    }
  };
  const processTableChanges = async (
    transforms: RecordTransform[],
    isUser: boolean,
    fetchUrl?: (props: IFetchNowProps) => Promise<string | undefined>,
    cb?: () => void
  ) => {
    const setRelated = (
      newOps: RecordOperation[],
      tb: RecordTransformBuilder,
      relationship: string,
      record: RecordIdentity,
      value: string
    ) => {
      let table = relationship;
      switch (relationship) {
        case 'transcriber':
        case 'editor':
          table = 'user';
      }
      newOps.push(
        ...ReplaceRelatedRecord(tb, record, relationship, table, value)
      );
    };
    const resetRelated = (
      newOps: RecordOperation[],
      tb: RecordTransformBuilder,
      relationship: string,
      record: RecordIdentity
    ) => {
      setRelated(newOps, tb, relationship, record, '');
    };

    for (const tr of transforms) {
      const tb = new RecordTransformBuilder();
      const localOps: RecordOperation[] = [];
      let upRec: UpdateRecordOperation;

      let myOps = tr.operations;
      if (!Array.isArray(myOps)) myOps = [myOps];
      // TT-7904: not over edits still waiting to send (queue, pull barrier).
      const live = coordinator?.sourceNames?.includes('remote')
        ? (coordinator.getSource('remote') as JSONAPISource)
        : undefined;
      const ops = withoutPendingFields(
        myOps.filter(
          (o) =>
            o.op !== 'updateRecord' ||
            Boolean((o as UpdateRecordOperation).record.relationships) ||
            ((o as UpdateRecordOperation).record.type === 'user' && isUser) //user doesn't have any
        ),
        [...(live?.requestQueue.entries ?? []), ...pullBarrierTasks()]
      );
      await backup.sync(() => ops);
      await memory.sync(() => ops);
      let reloadAllOrgs = false;
      let reloadedOrgs = false;
      let reloadAllProjects = false;
      let reloadedProjects = false;
      for (const o of myOps) {
        if (o.op === 'updateRecord') {
          upRec = o as UpdateRecordOperation;
          // TT-7913: a row created from this device's local record (ITF or
          // drain); the local record takes it over once all tables are in.
          if (offlineIdOf(upRec.record))
            pulledCopies.push({ type: upRec.record.type, id: upRec.record.id });
          if (
            !upRec.record.relationships &&
            !(isUser && upRec.record.type !== 'user')
          )
            //this is just an included record and wasn't changed
            continue;
          switch (upRec.record.type) {
            case 'section':
              if (upRec.record.relationships?.transcriber === undefined)
                resetRelated(localOps, tb, 'transcriber', upRec.record);
              if (upRec.record.relationships?.editor === undefined)
                resetRelated(localOps, tb, 'editor', upRec.record);
              break;

            case 'mediafile':
              //await CheckUploadLocal(upRec);
              if (upRec.record.relationships?.passage === undefined)
                resetRelated(localOps, tb, 'passage', upRec.record);
              const localId = remoteIdGuid(
                'mediafile',
                upRec.record?.keys?.remoteId ?? '',
                memory?.keyMap as RecordKeyMap
              );
              if (localId) {
                const mr = findRecord(
                  memory,
                  'mediafile',
                  localId
                ) as MediaFileD;
                if (related(mr, 'plan') === undefined)
                  setRelated(
                    localOps,
                    tb,
                    'plan',
                    mr,
                    (upRec.record.relationships?.plan?.data as RecordIdentity)
                      ?.id ?? ''
                  );
              }
              if (fetchUrl && upRec.record?.keys?.remoteId)
                await fetchUrl({
                  id: upRec.record.keys.remoteId,
                  cancelled: () => false,
                }); //downloads the file
              break;

            case 'user':
              SetUserLanguage(memory, user, setLanguage);
              break;

            case 'invitation':
              const userrec = GetUser(memory, user);
              if (
                (upRec.record as Invitation).attributes?.email.toLowerCase() ===
                userrec?.attributes?.email.toLowerCase()
              )
                AcceptInvitation(remote, upRec.record as InvitationD);
              break;
            case 'organizationmembership':
              const foundTheOrg = await reloadOrgs(
                upRec.record.id,
                !reloadedOrgs,
                false
              );
              reloadedOrgs = foundTheOrg || reloadedOrgs;
              reloadAllOrgs = !foundTheOrg || reloadAllOrgs;
              break;
            case 'groupmembership':
              const foundTheProject = await reloadProjects(
                upRec.record.id,
                !reloadedProjects,
                false
              );
              reloadedProjects = foundTheProject || reloadedProjects;
              reloadAllProjects = !foundTheProject || reloadAllProjects;
              break;
          }
        }
      }
      if (reloadAllOrgs) reloadOrgs('x', false, true);
      if (reloadAllProjects) reloadProjects('x', false, true);
      if (localOps.length > 0) {
        await backup.sync(() => localOps);
        await memory.sync(() => localOps);
      }
    }
    if (cb) cb();
  };

  try {
    const response = (await axiosGet(api, params, token)) as {
      data: DataChange | null;
    };
    const data = response?.data;
    if (data === null) return started;
    const changes = data?.attributes?.changes;
    const deletes = data?.attributes?.deleted;
    setDataChangeCount(changes.length + deletes.length);
    for (const table of changes) {
      if (table.ids.length > 0) {
        if (!remote) return started;
        const results = await remote.query(
          (q) =>
            q
              .findRecords(table.type)
              .filter({ attribute: 'id-list', value: table.ids.join('|') }),
          { fullResponse: true }
        );
        if (results?.transforms)
          await processTableChanges(
            results.transforms,
            table.type === 'user',
            fetchUrl,
            cb
          );
      }
    }
    await adoptPulledCopies();
    setDataChangeCount(deletes.length);
    const tb: RecordTransformBuilder = new RecordTransformBuilder();
    const removedOfflineIds = new Set<string>();

    for (let ix = 0; ix < deletes.length; ix++) {
      const table = deletes[ix] as ChangeList;
      const recordOps: RecordOperation[] = [];
      const offlineProjectIds: string[] = [];
      table.ids.forEach((r) => {
        const localId = remoteIdGuid(
          table.type,
          r.toString(),
          memory?.keyMap as RecordKeyMap
        );
        if (localId) {
          offlineProjectIds.push(
            ...offlineProjectIdsForDeleted(memory, user, table.type, localId)
          );
          switch (table.type) {
            case 'organizationmembership':
              reloadOrgs(localId, true, true);
              break;
            case 'groupmembership':
              reloadProjects(localId, true, true);
              break;
          }
          recordOps.push(
            tb.removeRecord({ type: table.type, id: localId }).toOperation()
          );
        }
      });
      const operations: RecordOperation[] = offlineProjectsFor(
        memory,
        offlineProjectIds
      )
        .filter((op) => !removedOfflineIds.has(op.id))
        .map((op) => {
          removedOfflineIds.add(op.id);
          return tb.removeRecord(op).toOperation();
        });
      operations.push(...recordOps);
      if (operations.length > 0) {
        await backup.sync(() => operations);
        await memory.sync(() => operations);
      }
    }

    setDataChangeCount(0);
    return data?.attributes?.startnext;
  } catch (e: any) {
    logError(Severity.error, errorReporter, e);
    if ((e.response?.data?.errors?.length ?? 0) > 0) {
      const s = e.response.data.errors[0].detail?.toString();
      if (s.startsWith('Project not')) return -2;
    }
    // axiosGet already retried; don't let doDataChanges/useSanityCheck hammer again
    if (isRetryableError(e)) return DATA_CHANGES_NETWORK_ABORT;
    return started;
  }
};
