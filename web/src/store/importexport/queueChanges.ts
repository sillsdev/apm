import type { Task } from '@orbit/core';
import type { RecordIdentity, RecordSchema } from '@orbit/records';

/**
 * TT-7912 (decision R1): what a session that lost its connection changed,
 * read from the remote source's queued update tasks rather than from records
 * changed since a snapshot. One QueueChange per record, the operations on it
 * merged in queue order, later ones winning per attribute and relationship.
 */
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
  /**
   * Transform ids of the tasks every operation of which is in `changes`. A
   * task left out stays in the queue and replays per item after the ITF.
   * That is a task holding an operation the server import can't apply (carried
   * in part), and every later task that touches a record such a task wrote, or
   * links to a record it added, removed or replaced the members of (held back
   * whole, so a later edit never reaches the server before an earlier one).
   * Also held back: the create of any record such a task names, so the
   * replay never names a record the ITF made and the client has no server
   * id for yet, and what depends on that create.
   */
  taskIds: string[];
  /**
   * Records added by a held-back task. They reach the server per item after
   * the ITF, so nothing in the ITF may link to them.
   */
  heldNew: RecordIdentity[];
}

export interface QueueLookup {
  schema: RecordSchema;
  serverId: (record: RecordIdentity) => string | undefined;
}

/**
 * Orbit types of the tables the server's sync import writes
 * (OfflineDataService.Sync.cs SyncWritableTables, table = type + 's').
 */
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

/**
 * The record keys a task's operations touch, read from the operations alone.
 * `writes`: records whose own row changes, including each member of a to-many
 * link (the server stores it as the member's foreign key). `links`: records
 * linked to through a hasOne. `pins`: records added or removed, and owners
 * of a to-many set that is replaced; a link to one of them depends on when
 * that change reaches the server.
 */
interface Footprint {
  writes: string[];
  links: string[];
  pins: string[];
  added: RecordIdentity[];
}

const footprintOf = (ops: readonly QueuedOp[]): Footprint => {
  const f: Footprint = { writes: [], links: [], pins: [], added: [] };
  const members = (
    owner: RecordIdentity,
    list: unknown[],
    replace: boolean
  ) => {
    for (const m of list) if (isIdentity(m)) f.writes.push(keyOf(m));
    if (replace) f.pins.push(keyOf(owner));
  };
  for (const op of ops) {
    const rec = op.record;
    f.writes.push(keyOf(rec));
    if (op.op === 'addRecord') f.added.push({ type: rec.type, id: rec.id });
    if (op.op === 'addRecord' || op.op === 'removeRecord')
      f.pins.push(keyOf(rec));
    if (isObject(rec.relationships)) {
      for (const value of Object.values(rec.relationships)) {
        const data = isObject(value) ? value.data : undefined;
        if (Array.isArray(data)) members(rec, data, true);
        else if (isIdentity(data)) f.links.push(keyOf(data));
      }
    }
    if (Array.isArray(op.relatedRecords)) members(rec, op.relatedRecords, true);
    if (isIdentity(op.relatedRecord)) {
      if (op.op === 'replaceRelatedRecord')
        f.links.push(keyOf(op.relatedRecord));
      else members(rec, [op.relatedRecord], false);
    }
  }
  return f;
};

export function collectQueueChanges(
  tasks: readonly Task[] | readonly unknown[],
  lookup: QueueLookup
): QueueChanges {
  // TT-7904: a task left in the queue replays per item after the ITF, and
  // per item a record is named by its server id. A record the ITF creates
  // gets that id only when a later pull brings its row, which can be after
  // the replay (startup, desktop reconnect). So the create of any record a
  // left-behind task names stays in the queue too, ahead of it in queue
  // order, and what depends on that create is held back in turn. Holding
  // more can name more, so run again until nothing is added.
  const forceHold = new Set<string>();
  for (;;) {
    const { result, named } = collectPass(tasks, lookup, forceHold);
    const grown = [...named].filter(
      (k) =>
        !forceHold.has(k) &&
        result.changes.some((c) => c.isNew && keyOf(c.record) === k)
    );
    if (grown.length === 0) return result;
    grown.forEach((k) => forceHold.add(k));
  }
}

/**
 * One pass of collectQueueChanges. A task that adds a record in `forceHold`
 * is held back whole. `named` lists the records the tasks left in the queue
 * name, written or linked.
 */
function collectPass(
  tasks: readonly Task[] | readonly unknown[],
  lookup: QueueLookup,
  forceHold: ReadonlySet<string>
): { result: QueueChanges; named: Set<string> } {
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

  /** Merges a record's attributes and relationships; false if one can't be sent. */
  const mergeRecord = (c: QueueChange, rec: QueuedOp['record']): boolean => {
    if (isObject(rec.attributes)) Object.assign(c.attributes, rec.attributes);
    if (!isObject(rec.relationships)) return true;
    let ok = true;
    for (const [rel, value] of Object.entries(rec.relationships)) {
      if (!isObject(value) || !('data' in value)) continue;
      const data = value.data;
      const def = relationshipDef(rec.type, rel);
      if (def?.kind === 'hasOne') {
        if (data === null) c.relationships[rel] = null;
        else if (isIdentity(data)) c.relationships[rel] = identityOf(data);
      } else if (def?.kind === 'hasMany' && Array.isArray(data)) {
        // A new record's members are all of them; an update replaces the set,
        // and the members it removed aren't in the operation.
        ok = linkMembers(rec, rel, data, rec) && c.isNew && ok;
      }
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

  // TT-7904: a task left in the queue replays after the ITF. A later task on
  // the same records must replay after it, not reach the server first in the
  // ITF, or the older value overwrites the newer one. So it is held back
  // whole (not in `changes` either: a create sent twice makes two rows), and
  // what it touches holds back the tasks after it in turn.
  const heldWrites = new Set<string>();
  const heldPins = new Set<string>();
  const heldNew: RecordIdentity[] = [];
  const hold = (f: Footprint) => {
    f.writes.forEach((k) => heldWrites.add(k));
    f.pins.forEach((k) => heldPins.add(k));
  };

  const taskIds: string[] = [];
  const named = new Set<string>();
  const leftInQueue = (f: Footprint) => {
    hold(f);
    f.writes.forEach((k) => named.add(k));
    f.links.forEach((k) => named.add(k));
  };
  for (const task of tasks) {
    const read = readTask(task);
    if (!read || read.ops.length === 0) continue;
    const f = footprintOf(read.ops.filter(isQueuedOp));
    const heldBack =
      f.added.some((r) => forceHold.has(keyOf(r))) ||
      f.writes.some((k) => heldWrites.has(k)) ||
      f.links.some((k) => heldPins.has(k));
    if (heldBack) {
      leftInQueue(f);
      heldNew.push(...f.added);
      continue;
    }
    let complete = true;
    for (const op of read.ops) {
      complete = isQueuedOp(op) && apply(op) && complete;
    }
    if (complete) taskIds.push(read.id);
    else leftInQueue(f);
  }
  return { result: { changes: [...byKey.values()], taskIds, heldNew }, named };
}

/**
 * TT-7904: the keys of the records a held-back task adds (`heldNew`), plus
 * the `takes` linked to or from one of them, in turn. Those records reach
 * the server per item after the ITF, so a local-only take linked with one
 * waits for the Upload Pending drain instead of going in the ITF.
 */
export function heldBackKeys(
  heldNew: readonly RecordIdentity[],
  takes: readonly RecordIdentity[],
  linksOf: (r: RecordIdentity) => (RecordIdentity | null)[]
): Set<string> {
  const held = new Map(heldNew.map((r) => [keyOf(r), r]));
  const linkKeys = (r: RecordIdentity) =>
    linksOf(r)
      .filter((t): t is RecordIdentity => t !== null)
      .map(keyOf);
  let grew = held.size > 0;
  while (grew) {
    grew = false;
    const linkedFromHeld = new Set([...held.values()].flatMap(linkKeys));
    for (const take of takes) {
      const k = keyOf(take);
      if (held.has(k)) continue;
      if (linkedFromHeld.has(k) || linkKeys(take).some((t) => held.has(t))) {
        held.set(k, take);
        grew = true;
      }
    }
  }
  return new Set(held.keys());
}
