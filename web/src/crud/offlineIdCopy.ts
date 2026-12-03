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

/**
 * Offline-id rule: a record created on this device is sent with its local id
 * as `offlineId`. When the server record comes back carrying that id, it
 * replaces the local copy. Returns the operation that removes the local copy,
 * or undefined when no such copy is in memory.
 */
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

/**
 * TT-7913: the queue-built ITF creates server rows for records added on this
 * device and keeps each local id as the row's offline-id. When the
 * data-changes pull brings such a row down, the deserializer gives it a new
 * Orbit id. The local record takes it over instead: what points at the
 * pulled copy is pointed at the local record, the local record gets the
 * server's keys, attributes and relationships, and the pulled copy goes. The
 * local id stays valid for everything that holds it (other local records,
 * offline projects, the open plan), and the caller maps the server id to it.
 *
 * Undefined when the pulled record is no copy of a local one.
 */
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
