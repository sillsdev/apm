import type Memory from '@orbit/memory';
import type {
  InitializedRecord,
  RecordIdentity,
  RecordOperation,
  RecordTransformBuilder,
} from '@orbit/records';
import { findRecord } from './tryFindRecord';

/** The `offlineId` a server record carries, or undefined when it has none. */
export const offlineIdOf = (
  record: Partial<InitializedRecord> | undefined
): string | undefined => {
  const id = (record?.attributes as { offlineId?: unknown } | undefined)
    ?.offlineId;
  return typeof id === 'string' && id !== '' ? id : undefined;
};

/** Offline-id rule: a server record carrying a local id as `offlineId`
 *  replaces that local copy. Undefined when no such copy is in memory. */
export const localCopyRemoval = (
  memory: Memory,
  serverRecord: InitializedRecord,
  tb: RecordTransformBuilder
): RecordOperation | undefined => {
  const offlineId = offlineIdOf(serverRecord);
  // A record whose own id is its offline id is the server copy itself.
  if (!offlineId || offlineId === serverRecord.id) return undefined;
  if (!findRecord(memory, serverRecord.type, offlineId)) return undefined;
  return tb
    .removeRecord({ type: serverRecord.type, id: offlineId })
    .toOperation();
};

/** What adoptServerCopy hands back: the operations, and the local record
 *  with the server's keys for the keyMap. */
export interface ServerCopyAdoption {
  operations: RecordOperation[];
  local: Pick<InitializedRecord, 'type' | 'id' | 'keys'>;
}

/** TT-7913: a pulled copy of a local record (by offline-id) merges into the
 *  local one, so the local id stays valid for all that holds it; see
 *  docs/offline-sync.md. Undefined when the pulled record copies none. */
export const adoptServerCopy = (
  memory: Memory,
  pulled: RecordIdentity,
  tb: RecordTransformBuilder
): ServerCopyAdoption | undefined => {
  const server = memory.cache.getRecordSync(pulled);
  const offlineId = offlineIdOf(server);
  if (!server || !offlineId || offlineId === server.id) return undefined;
  const local = findRecord(memory, server.type, offlineId);
  const serverKey = server.keys?.remoteId;
  if (!local || (local.keys?.remoteId && local.keys.remoteId !== serverKey))
    return undefined;
  const localId: RecordIdentity = { type: server.type, id: offlineId };
  const operations: RecordOperation[] = [];
  for (const {
    record,
    relationship,
  } of memory.cache.getInverseRelationshipsSync(server)) {
    const kind = memory.schema.getRelationship(record.type, relationship)?.kind;
    if (kind === 'hasOne') {
      operations.push(
        tb.replaceRelatedRecord(record, relationship, localId).toOperation()
      );
    } else if (kind === 'hasMany') {
      operations.push(
        tb.removeFromRelatedRecords(record, relationship, server).toOperation(),
        tb.addToRelatedRecords(record, relationship, localId).toOperation()
      );
    }
  }
  operations.push(
    tb
      .updateRecord({
        ...localId,
        keys: server.keys,
        attributes: server.attributes,
        relationships: server.relationships,
      })
      .toOperation(),
    tb.removeRecord(server).toOperation()
  );
  return { operations, local: { ...localId, keys: server.keys } };
};
