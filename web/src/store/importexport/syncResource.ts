import {
  JSONAPISerializers,
  type JSONAPIResourceSerializer,
} from '@orbit/jsonapi';
import type { InitializedRecord, RecordIdentity } from '@orbit/records';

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

/**
 * TT-7928: a record as the server's sync import (lambda ItfFullSync) reads
 * it. The serializer writes server ids, so a record made on this device, and
 * a link to one, would go without an id; the import then adds the row with
 * no offline-id, the data-changes pull can't match it to the local record
 * (adoptServerCopy), and the device keeps both. Each missing id is filled
 * with the local id instead, as the queue-built ITF writes it (buildQueueItf.ts
 * resourceWriter). Server ids are left as they are.
 */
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
