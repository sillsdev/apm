import { Task } from '@orbit/core';
import { RecordOperation } from '@orbit/records';

/** The fields of a remote request-queue task this filter reads. */
type QueueTask = Pick<Task, 'type' | 'data'>;

/**
 * Ops that write a record's data. replaceKey (the server id) and removeRecord
 * are never stale against a queued write, so they always sync.
 */
const DATA_OPS = new Set([
  'addRecord',
  'updateRecord',
  'replaceAttribute',
  'replaceRelatedRecord',
  'replaceRelatedRecords',
  'addToRelatedRecords',
  'removeFromRelatedRecords',
]);

// Orbit hands transform/task operations around as unknown or as one op or
// many; every entry is a RecordOperation once falsy values are dropped.
const opsOf = (operations: unknown): RecordOperation[] =>
  (Array.isArray(operations) ? operations : [operations]).filter(
    Boolean
  ) as RecordOperation[];

const recordKey = (op: RecordOperation) =>
  `${op.record?.type}:${op.record?.id}`;

// An update task's data is the transform it sends.
const taskRecordKeys = (task: QueueTask) =>
  opsOf((task.data as { operations?: unknown } | undefined)?.operations).map(
    recordKey
  );

/**
 * Operations from a remote transform that remote-sync should copy to memory.
 *
 * Server responses describe a record as it was when that request ran, which
 * can be older than local writes still waiting in the remote queue. Syncing
 * them reverts those writes in memory until their own responses arrive
 * (TT-7800: Submit, Reopen and Reject flipped step checkboxes back and forth).
 *
 * `queue` is the remote request queue; its first entry is the task whose
 * response this is. Two kinds of op are dropped:
 * - `included` records in an update's response, which @orbit/jsonapi turns
 *   into plain updateRecord ops for records the update did not touch;
 * - data ops for any record a *later* queued update will rewrite, e.g. the
 *   first of several queued passage writes coming back with the passage as
 *   it was before the others.
 * Everything else syncs; datachanges still delivers real server-side changes.
 *
 * `deviceCopyNewer` (TT-7904): a desktop start is replaying the queue before
 * it sends a due snapshot ITF. The replies describe the queued edits, which
 * are older than the Work Offline edits only the device holds, so no data
 * from a reply to a queued write is copied; the snapshot sends the device's.
 */
export function remoteSyncOperations(
  operations: unknown,
  queue: readonly QueueTask[],
  { deviceCopyNewer = false }: { deviceCopyNewer?: boolean } = {}
): RecordOperation[] {
  const ops = opsOf(operations);
  const [current, ...later] = queue;
  if (deviceCopyNewer && current?.type === 'update')
    return ops.filter((o) => !DATA_OPS.has(o.op));
  const own =
    current?.type === 'update' ? new Set(taskRecordKeys(current)) : undefined;
  const rewrittenLater = new Set(
    later.filter((t) => t.type === 'update').flatMap(taskRecordKeys)
  );
  return ops.filter((o) => {
    const key = recordKey(o);
    if (own && o.op === 'updateRecord' && !own.has(key)) return false;
    if (DATA_OPS.has(o.op) && rewrittenLater.has(key)) return false;
    return true;
  });
}

/** The attributes and relationships waiting writes set, by record. */
type Fields = { attributes: Set<string>; relationships: Set<string> };

const pendingFieldsOf = (pending: readonly QueueTask[]) => {
  const byRecord = new Map<string, Fields>();
  const fieldsFor = (op: RecordOperation) => {
    const key = recordKey(op);
    let f = byRecord.get(key);
    if (!f) {
      f = { attributes: new Set(), relationships: new Set() };
      byRecord.set(key, f);
    }
    return f;
  };
  for (const task of pending) {
    if (task.type !== 'update') continue;
    const data = task.data as { operations?: unknown } | undefined;
    for (const op of opsOf(data?.operations)) {
      const o = op as RecordOperation & {
        attribute?: string;
        relationship?: string;
      };
      if (o.op === 'updateRecord' || o.op === 'addRecord') {
        const f = fieldsFor(op);
        Object.keys(o.record?.attributes ?? {}).forEach((a) =>
          f.attributes.add(a)
        );
        Object.keys(o.record?.relationships ?? {}).forEach((r) =>
          f.relationships.add(r)
        );
      } else if (o.attribute) fieldsFor(op).attributes.add(o.attribute);
      else if (o.relationship) fieldsFor(op).relationships.add(o.relationship);
    }
  }
  return byRecord;
};

const without = <T>(
  values: Record<string, T> | undefined,
  skip: Set<string>
) => {
  if (!values) return undefined;
  const kept = Object.entries(values).filter(([k]) => !skip.has(k));
  return kept.length > 0 ? Object.fromEntries(kept) : undefined;
};

/**
 * TT-7904: pulled data-changes operations, less the fields that writes still
 * waiting in the remote queue will set, so the pull does not undo them in
 * memory. Data-changes leaves out this client's own changes, so nothing
 * would bring them back. Other fields still sync.
 */
export function withoutPendingFields(
  operations: unknown,
  pending: readonly QueueTask[]
): RecordOperation[] {
  const ops = opsOf(operations);
  const byRecord = pendingFieldsOf(pending);
  if (byRecord.size === 0) return ops;
  return ops.flatMap((op) => {
    const f = byRecord.get(recordKey(op));
    return f ? keepUnlessPending(op, f) : [op];
  });
}

/** One pulled op, less what `f` will set: [] when nothing of it is left. */
const keepUnlessPending = (op: RecordOperation, f: Fields) => {
  const o = op as RecordOperation & {
    attribute?: string;
    relationship?: string;
  };
  if (o.op === 'updateRecord') {
    const { attributes, relationships, ...rest } = o.record;
    const attrs = without(attributes, f.attributes);
    const rels = without(relationships, f.relationships);
    const record = {
      ...rest,
      ...(attrs && { attributes: attrs }),
      ...(rels && { relationships: rels }),
    };
    return [{ ...o, record } as RecordOperation];
  }
  if (o.attribute !== undefined)
    return f.attributes.has(o.attribute) ? [] : [op];
  if (o.relationship !== undefined)
    return f.relationships.has(o.relationship) ? [] : [op];
  return [op];
};
