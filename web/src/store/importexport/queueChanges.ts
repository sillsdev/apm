import type { Task } from '@orbit/core';
import type { RecordIdentity, RecordSchema } from '@orbit/records';

/** TT-7912 (R1): a lost-connection session's changes, read from the queued
 * tasks rather than a snapshot. One per record, its operations merged in
 * queue order, later ones winning per attribute and relationship. */
export interface QueueChange {
  /** The record's Orbit identity (local id). */
  record: RecordIdentity;
  /** The server's id for it, when the server has the row. */
  serverId: string | undefined;
  /** Added by a queued addRecord and not on the server. */
  isNew: boolean;
  /** Removed: the server archives (deletes) the row. */
  archived: boolean;
  /** Only the attributes the queued operations set. */
  attributes: Record<string, unknown>;
  /** Only the hasOne links the queued operations set; null clears one. */
  relationships: Record<string, RecordIdentity | null>;
}

export interface QueueChanges {
  /** In the order each record was first touched. */
  changes: QueueChange[];
  /** Ids of the tasks read. When `complete`, the ITF carries all of them. */
  taskIds: string[];
  /** False when an update task can't be carried in full: then no ITF is
   * sent and the whole queue replays per item (all-or-nothing). */
  complete: boolean;
  /** The first operation that could not be carried, for the log. */
  uncarried?: { op: string; type: string };
}

export interface QueueLookup {
  schema: RecordSchema;
  serverId: (record: RecordIdentity) => string | undefined;
}

/** Orbit types of the tables the server's sync import writes
 * (OfflineDataService.Sync.cs SyncWritableTables, table = type + 's'). */
export const SYNC_WRITABLE_TYPES: ReadonlySet<string> = new Set([
  'organization',
  'invitation',
  'graphic',
  'bible',
  'organizationmembership',
  'group',
  'groupmembership',
  'artifactcategory',
  'orgworkflowstep',
  'organizationscheme',
  'organizationschemestep',
  'organizationbible',
  'orgkeyterm',
  'orgkeytermreference',
  'orgkeytermtarget',
  'intellectualproperty',
  'project',
  'projectintegration',
  'plan',
  'section',
  'passage',
  'mediafile',
  'passagestatechange',
  'sectionresource',
  'sectionresourceuser',
  'sharedresource',
  'sharedresourcereference',
  'discussion',
  'comment',
]);

/** `type.relationship` of the to-many links the server stores (its JSON:API
 * HasMany: Project.cs plans, Group.cs projects and group-memberships). Any
 * other hasMany is only the inverse of its members' hasOne: the server has no
 * such field and drops it from a per-item PATCH
 * (AllowUnknownFieldsInRequestBody), so the ITF leaves it out too. */
export const SERVER_TO_MANY: ReadonlySet<string> = new Set([
  'project.plans',
  'group.projects',
  'group.groupMemberships',
]);

/** The server never adds or deletes a user from a sync; it updates the profile (UpdateUsers). */
export const PROFILE_TYPE = 'user';

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isIdentity = (value: unknown): value is RecordIdentity =>
  isObject(value) &&
  typeof value.type === 'string' &&
  typeof value.id === 'string' &&
  value.id !== '';

/** A queued operation, checked field by field: tasks come back from IndexedDB. */
interface QueuedOp {
  op: string;
  record: RecordIdentity & {
    attributes?: unknown;
    relationships?: unknown;
  };
  attribute?: unknown;
  value?: unknown;
  key?: unknown;
  relationship?: unknown;
  relatedRecord?: unknown;
  relatedRecords?: unknown;
}

const isQueuedOp = (value: unknown): value is QueuedOp =>
  isObject(value) && typeof value.op === 'string' && isIdentity(value.record);

/** The transform id and operations of a queued update, else undefined. */
const readTask = (
  task: unknown
): { id: string; ops: unknown[] } | undefined => {
  if (!isObject(task) || task.type !== 'update' || !isObject(task.data))
    return undefined;
  const { id, operations } = task.data;
  if (typeof id !== 'string') return undefined;
  const ops = Array.isArray(operations) ? operations : [operations];
  return { id, ops: ops.filter((o) => o !== undefined && o !== null) };
};

const keyOf = (r: RecordIdentity) => `${r.type}:${r.id}`;

const identityOf = (r: RecordIdentity | null) =>
  r && { type: r.type, id: r.id };

/** TT-7904: reads the queued update tasks into one change per record. All
 * or nothing: see docs/offline-sync.md, Catch-up path, Build. */
export function collectQueueChanges(
  tasks: readonly Task[] | readonly unknown[],
  lookup: QueueLookup
): QueueChanges {
  const byKey = new Map<string, QueueChange>();
  /** Added and removed in the queue: the server never sees them. */
  const dropped = new Set<string>();

  const get = (r: RecordIdentity): QueueChange => {
    const key = keyOf(r);
    let c = byKey.get(key);
    if (!c) {
      c = {
        record: { type: r.type, id: r.id },
        serverId: lookup.serverId(r),
        isNew: false,
        archived: false,
        attributes: {},
        relationships: {},
      };
      byKey.set(key, c);
    }
    return c;
  };

  const relationshipDef = (type: string, rel: string) =>
    lookup.schema.getModel(type).relationships?.[rel];

  /** hasOne name on the member side of a to-many link, if there is one. */
  const inverseOf = (type: string, rel: string) => {
    const def = relationshipDef(type, rel);
    if (def?.kind !== 'hasMany' || !def.inverse || Array.isArray(def.type))
      return undefined;
    const back = relationshipDef(def.type ?? '', def.inverse);
    return back?.kind === 'hasOne' ? def.inverse : undefined;
  };

  /** Points each member's hasOne side at `owner` (or clears it). */
  const linkMembers = (
    owner: RecordIdentity,
    rel: string,
    members: unknown[],
    target: RecordIdentity | null
  ): boolean => {
    const inverse = inverseOf(owner.type, rel);
    if (!inverse) return false;
    let ok = true;
    for (const m of members) {
      if (!isIdentity(m) || !SYNC_WRITABLE_TYPES.has(m.type)) ok = false;
      else if (!dropped.has(keyOf(m))) {
        const c = get(m);
        if (!c.archived) c.relationships[inverse] = identityOf(target);
      }
    }
    return ok;
  };

  /** Merges one relationship of a written record; false if it can't be sent. */
  const mergeRelationship = (
    c: QueueChange,
    rec: QueuedOp['record'],
    rel: string,
    data: unknown
  ): boolean => {
    const def = relationshipDef(rec.type, rel);
    if (def?.kind === 'hasOne') {
      if (data === null) c.relationships[rel] = null;
      else if (isIdentity(data)) c.relationships[rel] = identityOf(data);
      return true;
    }
    if (def?.kind !== 'hasMany' || !Array.isArray(data)) return true;
    // A whole-record write of a row the server has (the sheet's section
    // save) repeats a list the server doesn't store: per item it is
    // dropped, and each member's own update carries its link.
    if (!c.isNew && !SERVER_TO_MANY.has(`${rec.type}.${rel}`)) return true;
    // A new record's members are all of them; an update replaces the set,
    // and the members it removed aren't in the operation.
    return linkMembers(rec, rel, data, rec) && c.isNew;
  };

  /** Merges a record's attributes and relationships; false if one can't be sent. */
  const mergeRecord = (c: QueueChange, rec: QueuedOp['record']): boolean => {
    if (isObject(rec.attributes)) Object.assign(c.attributes, rec.attributes);
    if (!isObject(rec.relationships)) return true;
    let ok = true;
    for (const [rel, value] of Object.entries(rec.relationships)) {
      if (!isObject(value) || !('data' in value)) continue;
      ok = mergeRelationship(c, rec, rel, value.data) && ok;
    }
    return ok;
  };

  const replaceRelated = (op: QueuedOp): boolean => {
    const { record: rec, relationship: rel, relatedRecord: related } = op;
    if (typeof rel !== 'string') return false;
    if (relationshipDef(rec.type, rel)?.kind !== 'hasOne') return false;
    if (related === null) {
      get(rec).relationships[rel] = null;
      return true;
    }
    if (!isIdentity(related)) return false;
    get(rec).relationships[rel] = identityOf(related);
    return true;
  };

  const remove = (rec: RecordIdentity): boolean => {
    const c = get(rec);
    if (c.isNew) {
      byKey.delete(keyOf(rec));
      dropped.add(keyOf(rec));
    } else {
      c.archived = true;
      c.attributes = {};
      c.relationships = {};
    }
    return true;
  };

  /** One handler per operation kind; false when the ITF can't carry it. */
  const byKind: Record<string, (op: QueuedOp) => boolean> = {
    addRecord: (op) => {
      const c = get(op.record);
      c.isNew = c.serverId === undefined;
      return mergeRecord(c, op.record);
    },
    updateRecord: (op) => mergeRecord(get(op.record), op.record),
    replaceAttribute: (op) => {
      if (typeof op.attribute !== 'string') return false;
      get(op.record).attributes[op.attribute] = op.value;
      return true;
    },
    replaceKey: (op) => {
      const c = get(op.record);
      if (op.key === 'remoteId' && typeof op.value === 'string' && op.value) {
        c.serverId = op.value;
        c.isNew = false;
      }
      return true;
    },
    replaceRelatedRecord: replaceRelated,
    addToRelatedRecords: (op) =>
      typeof op.relationship === 'string' &&
      linkMembers(op.record, op.relationship, [op.relatedRecord], op.record),
    removeFromRelatedRecords: (op) =>
      typeof op.relationship === 'string' &&
      linkMembers(op.record, op.relationship, [op.relatedRecord], null),
    replaceRelatedRecords: (op) => {
      if (
        typeof op.relationship === 'string' &&
        Array.isArray(op.relatedRecords)
      )
        linkMembers(op.record, op.relationship, op.relatedRecords, op.record);
      // The members it removed aren't in the operation.
      return false;
    },
    removeRecord: (op) => remove(op.record),
  };
  // A Map, so an op named like an Object.prototype member finds nothing.
  const handlers = new Map(Object.entries(byKind));

  /** A user's profile: updated only, and only a user the server has. */
  const applyProfile = (op: QueuedOp): boolean => {
    const profile =
      (op.op === 'updateRecord' || op.op === 'replaceAttribute') &&
      lookup.serverId(op.record) !== undefined;
    if (profile) get(op.record);
    return profile;
  };

  const apply = (op: QueuedOp): boolean => {
    const rec = op.record;
    if (rec.type === PROFILE_TYPE) return applyProfile(op);
    if (!SYNC_WRITABLE_TYPES.has(rec.type)) return false;
    // Nothing more to send for a row deleted, or never sent, before this.
    if (dropped.has(keyOf(rec)) || byKey.get(keyOf(rec))?.archived) return true;
    return handlers.get(op.op)?.(op) ?? false;
  };

  const taskIds: string[] = [];
  let uncarried: QueueChanges['uncarried'];
  for (const task of tasks) {
    // Not an update (a query shares the queue): neither carried nor a reason
    // to fall back.
    const read = readTask(task);
    if (!read || read.ops.length === 0) continue;
    taskIds.push(read.id);
    for (const op of read.ops) {
      if (isQueuedOp(op) && apply(op)) continue;
      uncarried ??= {
        op: isObject(op) && typeof op.op === 'string' ? op.op : 'unknown',
        type: isQueuedOp(op) ? op.record.type : 'unknown',
      };
    }
  }
  const complete = uncarried === undefined;
  return {
    changes: [...byKey.values()],
    taskIds,
    complete,
    ...(complete ? {} : { uncarried }),
  };
}
