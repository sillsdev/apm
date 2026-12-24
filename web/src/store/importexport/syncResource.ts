import {
  JSONAPISerializers,
  type JSONAPIResourceSerializer,
} from '@orbit/jsonapi';
import type { InitializedRecord, RecordIdentity } from '@orbit/records';
import type { OfflineDelete } from '../../utils/offlineDeletes';

type ResourceIdentity = { type: string; id?: string };

export interface SyncResource {
  type: string;
  id?: string;
  attributes?: Record<string, unknown>;
  relationships?: Record<
    string,
    { data?: ResourceIdentity | ResourceIdentity[] | null }
  >;
}

/** TT-7928: fills missing ids (records made here, links to them) with the
 * local id, as buildQueueItf does; without an offline-id the pull can't match
 * the server row (adoptServerCopy) and the device keeps both. */
export const syncResource = (
  ser: JSONAPIResourceSerializer,
  record: InitializedRecord
): SyncResource => {
  const resource = ser.serialize(record) as unknown as SyncResource;
  if (resource.id === undefined) resource.id = record.id;
  const fieldSer = ser.serializerFor(JSONAPISerializers.ResourceField);
  for (const [name, link] of Object.entries(record.relationships ?? {})) {
    const targets = link?.data as
      RecordIdentity | RecordIdentity[] | null | undefined;
    if (!targets) continue;
    const field = String(
      fieldSer ? fieldSer.serialize(name, { type: record.type }) : name
    );
    const written = resource.relationships?.[field]?.data;
    if (!written) continue;
    if (Array.isArray(targets) && Array.isArray(written)) {
      targets.forEach((target, i) => {
        const out = written[i];
        if (out && out.id === undefined) out.id = target.id;
      });
    } else if (!Array.isArray(targets) && !Array.isArray(written)) {
      if (written.id === undefined) written.id = targets.id;
    }
  }
  return resource;
};

/** TT-7904: a server row deleted in desktop offline mode, written as
 * buildQueueItf writes a remove: server id, archived. Only type and server id
 * are known, as the record is gone locally. */
export const archivedResource = (
  ser: JSONAPIResourceSerializer,
  row: Pick<OfflineDelete, 'type' | 'remoteId'>
): SyncResource => {
  const typeSer = ser.serializerFor(JSONAPISerializers.ResourceType);
  if (!typeSer) throw new Error('no JSON:API type serializer');
  return {
    type: String(typeSer.serialize(row.type)),
    id: row.remoteId,
    attributes: { archived: true },
  };
};
