import type { Task } from '@orbit/core';
import type Memory from '@orbit/memory';
import type {
  InitializedRecord,
  RecordIdentity,
  RecordKeyMap,
  RecordOperation,
} from '@orbit/records';
import { offlineIdOf } from '../crud/offlineIdCopy';

/**
 * TT-7913 (Q8/Q15): the queued offline edits a catch-up splits. Pure: it
 * reads the queue's tasks and returns new ones, never sending or persisting.
 *
 * What the server's ITF import applies (OfflineDataService, ProcessITF): ten
 * tables, some only created, some only updated, and on four of them only a
 * few fields. An edit is "carried" only when the import really applies it;
 * anything else must still be replayed, or it is lost.
 */
interface ImportRule {
  /** The import creates new rows (matched by offline-id). */
  create: boolean;
  /** The import updates existing rows: every field, none, or only these. */
  update: 'all' | 'none' | { attributes: string[]; relationships: string[] };
}
/** Set on every write; never the reason an edit is not carried. */
const BOOKKEEPING = ['dateCreated', 'dateUpdated', 'lastModifiedBy'];
const someFields = (attributes: string[], relationships: string[] = []) => ({
  attributes: [...attributes, ...BOOKKEEPING],
  relationships: [...relationships, 'lastModifiedByUser'],
});
const ITF_IMPORT: Readonly<Record<string, ImportRule>> = {
  comment: { create: true, update: 'all' },
  discussion: { create: true, update: 'all' },
  mediafile: { create: true, update: 'all' },
  intellectualproperty: { create: true, update: 'none' },
  orgkeytermtarget: { create: true, update: 'none' },
  passagestatechange: { create: true, update: 'none' },
  passage: { create: false, update: someFields(['state', 'stepComplete']) },
  section: {
    create: false,
    update: someFields(['state'], ['editor', 'transcriber']),
  },
  groupmembership: { create: false, update: someFields(['fontSize']) },
  user: {
    create: false,
    update: someFields([
      'digestPreference',
      'familyName',
      'givenName',
      'hotKeys',
      'locale',
      'name',
      'newsPreference',
      'phone',
      'timezone',
      'uilanguagebcp47',
    ]),
  },
};

const recordKey = (r: RecordIdentity) => `${r.type}:${r.id}`;

export const itfRecordKeys = (records: readonly RecordIdentity[]) =>
  new Set(records.map(recordKey));

const isRecordIdentity = (value: unknown): value is RecordIdentity =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as RecordIdentity).type === 'string' &&
  typeof (value as RecordIdentity).id === 'string';

/** An operation read back from a persisted task, with the fields we use. */
type QueuedOp = RecordOperation & {
  record: RecordIdentity & Partial<InitializedRecord>;
  relationship?: string;
  attribute?: string;
  relatedRecord?: RecordIdentity | null;
  relatedRecords?: RecordIdentity[];
};

const isQueuedOp = (value: unknown): value is QueuedOp =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as QueuedOp).op === 'string' &&
  isRecordIdentity((value as QueuedOp).record);

/** Operations of a queued update, read from a task persisted in IndexedDB. */
export const taskOperations = (task: Task): unknown[] => {
  if (task.type !== 'update') return [];
  const data = task.data;
  if (typeof data !== 'object' || data === null) return [];
  const ops = (data as { operations?: unknown }).operations;
  if (Array.isArray(ops)) return ops;
  return ops === undefined ? [] : [ops];
};

const withOperations = (task: Task, operations: unknown[], suffix = '') => {
  const data = task.data as { id?: unknown };
  const id = typeof data.id === 'string' ? data.id + suffix : data.id;
  return { ...task, data: { ...data, id, operations } } as Task;
};

/**
 * An edit to a table the ITF import reads, except a new row of a table it
 * only updates: that row must exist on the server before the ITF refers to
 * it, so it replays first. Catch-up parks these until the ITF is sent.
 */
const isItfTableOp = (op: QueuedOp) => {
  const rule = ITF_IMPORT[op.record.type];
  return rule !== undefined && (op.op !== 'addRecord' || rule.create);
};

const touchedFields = (op: QueuedOp) => {
  if (op.op === 'replaceAttribute')
    return { attributes: [op.attribute ?? ''], relationships: [] };
  if (op.op === 'updateRecord')
    return {
      attributes: Object.keys(op.record.attributes ?? {}),
      relationships: Object.keys(op.record.relationships ?? {}),
    };
  if (op.op === 'replaceKey') return undefined;
  return { attributes: [], relationships: [op.relationship ?? ''] };
};

const importUpdates = (op: QueuedOp, update: ImportRule['update']) => {
  if (update === 'all' || update === 'none') return update === 'all';
  const fields = touchedFields(op);
  return (
    fields !== undefined &&
    fields.attributes.every((a) => update.attributes.includes(a)) &&
    fields.relationships.every((r) => update.relationships.includes(r))
  );
};

/**
 * True when the ITF already sends what this operation would: it writes a
 * record the export included, on a table and with fields the server import
 * applies. A delete is never carried (the ITF holds records, not removals).
 */
export const isOpCarriedByItf = (
  op: unknown,
  carried: ReadonlySet<string>
): boolean => {
  if (!isQueuedOp(op) || !carried.has(recordKey(op.record))) return false;
  const rule = ITF_IMPORT[op.record.type];
  if (!rule || op.op === 'removeRecord') return false;
  if (op.op === 'addRecord') return rule.create;
  return importUpdates(op, rule.update);
};

/**
 * Removes the operations an ITF carried. A task left with some operations
 * keeps them (a mixed task is split, not replayed whole); one left with none
 * is dropped.
 */
export const dropCarriedOps = (
  tasks: readonly Task[],
  carried: ReadonlySet<string>
): Task[] =>
  tasks.flatMap((task) => {
    const ops = taskOperations(task);
    const kept = ops.filter((op) => !isOpCarriedByItf(op, carried));
    if (kept.length === ops.length) return [task];
    return kept.length > 0 ? [withOperations(task, kept)] : [];
  });

/** `type:id` of every record these tasks create. */
export const addedRecordKeys = (tasks: readonly Task[]): string[] =>
  tasks.flatMap((task) =>
    taskOperations(task)
      .filter((op) => isQueuedOp(op) && op.op === 'addRecord')
      .map((op) => recordKey((op as QueuedOp).record))
  );

/** Maps a local record to the identity the server knows it by. */
export interface RecordResolver {
  /** Undefined while the record exists only on this device. */
  resolve: (ref: RecordIdentity) => RecordIdentity | undefined;
}

/**
 * Resolves through Orbit memory. A record the server has is kept; a local
 * copy the data-changes pull replaced (offline-id rule: the server row
 * carries the local id as `offlineId`, and DeleteLocalCopy removed the local
 * one) maps to the pulled record.
 */
export const createMemoryResolver = (
  memory: Pick<Memory, 'cache'> & { keyMap?: RecordKeyMap }
): RecordResolver => {
  const onServer = (type: string, id: string) =>
    Boolean(memory.keyMap?.idToKey(type, 'remoteId', id));
  const byOfflineId = new Map<string, Map<string, string>>();
  const pulledCopy = (type: string, offlineId: string) => {
    let index = byOfflineId.get(type);
    if (!index) {
      index = new Map();
      for (const r of memory.cache.getRecordsSync(type)) {
        const key = offlineIdOf(r);
        if (key) index.set(key, r.id);
      }
      byOfflineId.set(type, index);
    }
    return index.get(offlineId);
  };
  return {
    resolve: (ref) => {
      if (onServer(ref.type, ref.id)) return ref;
      const id = pulledCopy(ref.type, ref.id);
      return id && onServer(ref.type, id) ? { type: ref.type, id } : undefined;
    },
  };
};

type Resolve = (ref: RecordIdentity) => RecordIdentity | undefined;

const resolveData = (data: unknown, resolve: Resolve) => {
  if (Array.isArray(data)) {
    const mapped = data.map((d) => (isRecordIdentity(d) ? resolve(d) : d));
    return mapped.includes(undefined) ? undefined : { value: mapped };
  }
  if (!isRecordIdentity(data)) return { value: data };
  const ref = resolve(data);
  return ref ? { value: ref } : undefined;
};

const resolveRelationships = (
  relationships: InitializedRecord['relationships'],
  resolve: Resolve
) => {
  if (!relationships) return { value: relationships };
  const out: Record<string, unknown> = {};
  for (const [name, rel] of Object.entries(relationships)) {
    const data = (rel as { data?: unknown } | undefined)?.data;
    if (data === undefined) {
      out[name] = rel;
      continue;
    }
    const resolved = resolveData(data, resolve);
    if (!resolved) return undefined;
    out[name] = { ...rel, data: resolved.value };
  }
  return { value: out as InitializedRecord['relationships'] };
};

/**
 * The operation with every record it points at mapped to the identity the
 * server knows, or undefined while any of them exists only on this device.
 * A new record's own id is left alone: the server creates it.
 */
const resolveOp = (op: QueuedOp, resolveRef: Resolve): QueuedOp | undefined => {
  let changed = false;
  const resolve: Resolve = (ref) => {
    const found = resolveRef(ref);
    if (found && found.id !== ref.id) changed = true;
    return found;
  };
  let record = op.record;
  if (op.op !== 'addRecord') {
    const target = resolve(op.record);
    if (!target) return undefined;
    record = { ...op.record, id: target.id };
  }
  const relationships = resolveRelationships(op.record.relationships, resolve);
  if (!relationships) return undefined;
  if (relationships.value)
    record = { ...record, relationships: relationships.value };
  const out: QueuedOp = { ...op, record };
  if (op.relatedRecord) {
    const related = resolve(op.relatedRecord);
    if (!related) return undefined;
    out.relatedRecord = related;
  }
  if (op.relatedRecords) {
    const related = resolveData(op.relatedRecords, resolve);
    if (!related) return undefined;
    out.relatedRecords = related.value as RecordIdentity[];
  }
  // Unchanged operations stay the same objects, so an untouched task is
  // queued again as it was.
  return changed ? out : op;
};

export interface TaskSplit {
  /** Can be sent now, in this order (references already rewritten). */
  ready: Task[];
  /** Must wait: for the ITF, or for a device-only record to reach the server. */
  parked: Task[];
}

export interface SplitOptions {
  /** Park every edit the ITF could carry (before the ITF is sent). */
  parkItfOps: boolean;
  /** `type:id` of records that tasks already queued ahead will create. */
  addedAhead?: Iterable<string>;
}

/** Suffix for the parked half of a split task, so the halves keep distinct ids. */
const PARKED_SUFFIX = '~held';

/** Order and creation state carried from one operation to the next. */
interface SplitState {
  parkItfOps: boolean;
  /** Records a ready operation ahead creates. */
  added: Set<string>;
  /** Records a parked operation ahead touches. */
  blocked: Set<string>;
  resolve: Resolve;
}

/** The operation ready to send (rewritten), or undefined to park it. */
const readyOp = (op: QueuedOp, state: SplitState) => {
  if (state.parkItfOps && isItfTableOp(op)) return undefined;
  if (state.blocked.has(recordKey(op.record))) return undefined;
  return resolveOp(op, state.resolve);
};

const splitTask = (task: Task, state: SplitState): TaskSplit => {
  const ops = taskOperations(task);
  const readyOps: unknown[] = [];
  const parkedOps: unknown[] = [];
  for (const op of ops) {
    if (!isQueuedOp(op)) {
      // Not a record operation we can read: send it as it was.
      readyOps.push(op);
      continue;
    }
    const ready = readyOp(op, state);
    if (ready) {
      readyOps.push(ready);
      if (ready.op === 'addRecord') state.added.add(recordKey(ready.record));
    } else {
      parkedOps.push(op);
      state.blocked.add(recordKey(op.record));
    }
  }
  if (parkedOps.length === 0) {
    const unchanged = readyOps.every((op, i) => op === ops[i]);
    return {
      ready: [unchanged ? task : withOperations(task, readyOps)],
      parked: [],
    };
  }
  if (readyOps.length === 0) return { ready: [], parked: [task] };
  return {
    ready: [withOperations(task, readyOps)],
    parked: [withOperations(task, parkedOps, PARKED_SUFFIX)],
  };
};

/**
 * Splits the queue in order. An operation is ready when the server knows
 * every record it points at, or a ready operation ahead creates it; it is
 * parked when it points at a device-only record (a held-back operation),
 * when `parkItfOps` and the ITF could carry it, or when it touches a record a
 * parked operation ahead touched, so the two keep their order.
 */
export const splitQueueForCatchUp = (
  tasks: readonly Task[],
  resolver: RecordResolver,
  { parkItfOps, addedAhead = [] }: SplitOptions
): TaskSplit => {
  const added = new Set(addedAhead);
  const state: SplitState = {
    parkItfOps,
    added,
    blocked: new Set(),
    resolve: (ref) => (added.has(recordKey(ref)) ? ref : resolver.resolve(ref)),
  };
  const split: TaskSplit = { ready: [], parked: [] };
  for (const task of tasks) {
    const { ready, parked } = splitTask(task, state);
    split.ready.push(...ready);
    split.parked.push(...parked);
  }
  return split;
};
