/**
 * TT-7913: web catch-up splits the queued offline edits three ways. Edits the
 * ITF can carry wait for the ITF; edits that point at a record only this
 * device has (a held-back operation) wait until the data-changes pull has
 * brought that record's server copy down; the rest replay first.
 */
import type { Task } from '@orbit/core';
import type { RecordIdentity } from '@orbit/records';
import {
  createMemoryResolver,
  dropCarriedOps,
  isOpCarriedByItf,
  itfRecordKeys,
  splitQueueForCatchUp,
  taskOperations,
  type RecordResolver,
} from './catchUpQueue';
import { CATCH_UP_THRESHOLD, isCatchUpBacklog } from './catchUpThreshold';

type Op = Record<string, unknown>;
const update = (id: string, operations: Op[]): Task => ({
  type: 'update',
  data: { id, operations },
});
const opsOf = (task: Task) => taskOperations(task);
const idOf = (task: Task) => (task.data as { id: string }).id;

/** Server ids known for these local ids; everything else is device-only. */
const resolverFor = (
  onServer: string[],
  replaced: Record<string, string> = {}
): RecordResolver => ({
  resolve: (ref: RecordIdentity) => {
    if (onServer.includes(ref.id)) return ref;
    const id = replaced[ref.id];
    return id ? { type: ref.type, id } : undefined;
  },
});

const linkResource = (resourceId: string, mediafileId: string) =>
  update(`t-${resourceId}`, [
    {
      op: 'addRecord',
      record: {
        type: 'sectionresource',
        id: resourceId,
        attributes: { description: 'r' },
        relationships: {
          section: { data: { type: 'section', id: 's1' } },
          mediafile: { data: { type: 'mediafile', id: mediafileId } },
        },
      },
    },
  ]);
const renameTeam = update('t-org', [
  {
    op: 'replaceAttribute',
    record: { type: 'organization', id: 'o1' },
    attribute: 'name',
    value: 'x',
  },
]);
const addComment = update('t-comment', [
  {
    op: 'addRecord',
    record: {
      type: 'comment',
      id: 'c1',
      relationships: {
        discussion: { data: { type: 'discussion', id: 'd1' } },
      },
    },
  },
]);

describe('catch-up threshold (Q7)', () => {
  it('starts catch-up at N, not below', () => {
    expect(isCatchUpBacklog(CATCH_UP_THRESHOLD - 1)).toBe(false);
    expect(isCatchUpBacklog(CATCH_UP_THRESHOLD)).toBe(true);
    expect(isCatchUpBacklog(0)).toBe(false);
  });
});

describe('splitQueueForCatchUp (TT-7913)', () => {
  const server = resolverFor(['s1', 'o1', 'd1', 'm-server', 'p1']);

  it('replays an edit outside the ITF whose records are all on the server', () => {
    const task = linkResource('sr1', 'm-server');
    const { ready, parked } = splitQueueForCatchUp([renameTeam, task], server, {
      parkItfOps: true,
    });
    expect(ready).toEqual([renameTeam, task]);
    expect(parked).toEqual([]);
  });

  it('parks edits the ITF can carry until the ITF is sent', () => {
    const { ready, parked } = splitQueueForCatchUp(
      [addComment, renameTeam],
      server,
      { parkItfOps: true }
    );
    expect(ready).toEqual([renameTeam]);
    expect(parked).toEqual([addComment]);
  });

  it('holds back an edit that points at an offline take', () => {
    const task = linkResource('sr1', 'take-key');
    const { ready, parked } = splitQueueForCatchUp([task, renameTeam], server, {
      parkItfOps: true,
    });
    expect(ready).toEqual([renameTeam]);
    expect(parked).toEqual([task]);
  });

  it('a record created by an earlier replayed edit is not device-only', () => {
    const link = update('t-link', [
      {
        op: 'replaceRelatedRecord',
        record: { type: 'sectionresource', id: 'sr1' },
        relationship: 'section',
        relatedRecord: { type: 'section', id: 's1' },
      },
    ]);
    const { ready, parked } = splitQueueForCatchUp(
      [linkResource('sr1', 'm-server'), link],
      server,
      { parkItfOps: true }
    );
    expect(ready.map(idOf)).toEqual(['t-sr1', 't-link']);
    expect(parked).toEqual([]);
  });

  it('keeps a later edit behind a parked edit of the same record', () => {
    const rename = update('t-rename', [
      {
        op: 'replaceAttribute',
        record: { type: 'sectionresource', id: 'sr1' },
        attribute: 'description',
        value: 'later',
      },
    ]);
    const { ready, parked } = splitQueueForCatchUp(
      [linkResource('sr1', 'take-key'), rename],
      server,
      { parkItfOps: true }
    );
    expect(ready).toEqual([]);
    expect(parked.map(idOf)).toEqual(['t-sr1', 't-rename']);
  });

  it('splits a mixed edit: the plain part replays, the rest is parked', () => {
    const mixed = update('t-mixed', [
      {
        op: 'replaceAttribute',
        record: { type: 'comment', id: 'c1' },
        attribute: 'commentText',
        value: 'x',
      },
      {
        op: 'replaceAttribute',
        record: { type: 'organization', id: 'o1' },
        attribute: 'name',
        value: 'y',
      },
    ]);
    const { ready, parked } = splitQueueForCatchUp([mixed], server, {
      parkItfOps: true,
    });
    expect(ready.map(opsOf)).toEqual([[opsOf(mixed)[1]]]);
    expect(idOf(ready[0])).toBe('t-mixed');
    expect(parked.map(opsOf)).toEqual([[opsOf(mixed)[0]]]);
    // A distinct id, so the two halves are never taken for one another.
    expect(idOf(parked[0])).not.toBe('t-mixed');
  });

  it('replays a new passage first: the ITF only updates passages', () => {
    const addPassage = update('t-psg', [
      {
        op: 'addRecord',
        record: {
          type: 'passage',
          id: 'p-new',
          relationships: { section: { data: { type: 'section', id: 's1' } } },
        },
      },
    ]);
    const { ready } = splitQueueForCatchUp([addPassage], server, {
      parkItfOps: true,
    });
    expect(ready).toEqual([addPassage]);
  });

  it('rewrites a held-back reference once the server copy is pulled', () => {
    const task = linkResource('sr1', 'take-key');
    const afterPull = resolverFor(['s1'], { 'take-key': 'm-pulled' });
    const { ready, parked } = splitQueueForCatchUp([task], afterPull, {
      parkItfOps: false,
    });
    expect(parked).toEqual([]);
    const [op] = opsOf(ready[0]) as Array<{
      record: { relationships: Record<string, { data: RecordIdentity }> };
    }>;
    expect(op.record.relationships.mediafile.data).toEqual({
      type: 'mediafile',
      id: 'm-pulled',
    });
    expect(op.record.relationships.section.data).toEqual({
      type: 'section',
      id: 's1',
    });
    // The queued original is not changed in place.
    expect(
      (opsOf(task)[0] as typeof op).record.relationships.mediafile.data.id
    ).toBe('take-key');
  });

  it('leaves an edit parked while a record it points at is still device-only', () => {
    const task = linkResource('sr1', 'take-key');
    const { ready, parked } = splitQueueForCatchUp([task], server, {
      parkItfOps: false,
    });
    expect(ready).toEqual([]);
    expect(parked).toEqual([task]);
  });

  it('counts records the queue ahead will create', () => {
    const task = linkResource('sr1', 'm-new');
    const { ready } = splitQueueForCatchUp([task], server, {
      parkItfOps: false,
      addedAhead: ['mediafile:m-new'],
    });
    expect(ready).toEqual([task]);
  });

  it('passes queries and malformed tasks through untouched', () => {
    const query: Task = { type: 'query', data: {} };
    const empty: Task = { type: 'update' };
    const { ready, parked } = splitQueueForCatchUp([query, empty], server, {
      parkItfOps: true,
    });
    expect(ready).toEqual([query, empty]);
    expect(parked).toEqual([]);
  });

  it('returns nothing for an empty queue', () => {
    expect(splitQueueForCatchUp([], server, { parkItfOps: true })).toEqual({
      ready: [],
      parked: [],
    });
  });
});

describe('isOpCarriedByItf: what the server import applies', () => {
  const carried = itfRecordKeys([
    { type: 'passage', id: 'p1' },
    { type: 'section', id: 's1' },
    { type: 'comment', id: 'c1' },
    { type: 'intellectualproperty', id: 'ip1' },
    { type: 'project', id: 'pr1' },
  ]);
  const attr = (type: string, id: string, attribute: string): Op => ({
    op: 'replaceAttribute',
    record: { type, id },
    attribute,
    value: 'x',
  });

  it('carries a passage state change, not a passage title change', () => {
    expect(
      isOpCarriedByItf(attr('passage', 'p1', 'stepComplete'), carried)
    ).toBe(true);
    expect(isOpCarriedByItf(attr('passage', 'p1', 'title'), carried)).toBe(
      false
    );
  });

  it('carries a full updateRecord only when every field is imported', () => {
    const full = {
      op: 'updateRecord',
      record: {
        type: 'passage',
        id: 'p1',
        attributes: { stepComplete: '{}', title: 'x', dateUpdated: 'now' },
      },
    };
    const state = {
      op: 'updateRecord',
      record: {
        type: 'passage',
        id: 'p1',
        attributes: { stepComplete: '{}', dateUpdated: 'now' },
      },
    };
    expect(isOpCarriedByItf(full, carried)).toBe(false);
    expect(isOpCarriedByItf(state, carried)).toBe(true);
  });

  it('carries a section editor change but not a new section', () => {
    const editor = {
      op: 'replaceRelatedRecord',
      record: { type: 'section', id: 's1' },
      relationship: 'editor',
      relatedRecord: { type: 'user', id: 'u1' },
    };
    const add = { op: 'addRecord', record: { type: 'section', id: 's1' } };
    expect(isOpCarriedByItf(editor, carried)).toBe(true);
    expect(isOpCarriedByItf(add, carried)).toBe(false);
  });

  it('carries a new comment and a comment edit', () => {
    expect(
      isOpCarriedByItf(
        { op: 'addRecord', record: { type: 'comment', id: 'c1' } },
        carried
      )
    ).toBe(true);
    expect(
      isOpCarriedByItf(attr('comment', 'c1', 'commentText'), carried)
    ).toBe(true);
  });

  it('carries a new intellectual property but not an edit to one', () => {
    const add = {
      op: 'addRecord',
      record: { type: 'intellectualproperty', id: 'ip1' },
    };
    expect(isOpCarriedByItf(add, carried)).toBe(true);
    expect(
      isOpCarriedByItf(
        attr('intellectualproperty', 'ip1', 'rightsHolder'),
        carried
      )
    ).toBe(false);
  });

  it('never carries a table the import skips, a delete, or a record not in it', () => {
    expect(isOpCarriedByItf(attr('project', 'pr1', 'name'), carried)).toBe(
      false
    );
    expect(
      isOpCarriedByItf(
        { op: 'removeRecord', record: { type: 'comment', id: 'c1' } },
        carried
      )
    ).toBe(false);
    expect(
      isOpCarriedByItf(attr('comment', 'c2', 'commentText'), carried)
    ).toBe(false);
  });
});

describe('dropCarriedOps (TT-7913)', () => {
  const carried = itfRecordKeys([{ type: 'comment', id: 'c1' }]);

  it('drops carried edits, keeps the rest in order, and splits a mixed edit', () => {
    const mixed = update('t-mixed', [
      { op: 'addRecord', record: { type: 'comment', id: 'c1' } },
      {
        op: 'removeRecord',
        record: { type: 'comment', id: 'c0' },
      },
    ]);
    const kept = dropCarriedOps([addComment, renameTeam, mixed], carried);
    expect(kept.map(idOf)).toEqual(['t-org', 't-mixed']);
    expect(opsOf(kept[1])).toEqual([opsOf(mixed)[1]]);
  });

  it('returns the same tasks when nothing is carried', () => {
    const tasks = [renameTeam];
    expect(dropCarriedOps(tasks, new Set())).toEqual(tasks);
  });
});

describe('createMemoryResolver', () => {
  const keyMap = {
    idToKey: (_type: string, _key: string, id: string) =>
      ({ 'local-on-server': '11', 'pulled-copy': '12' })[id],
  };
  const records: Record<string, unknown[]> = {
    mediafile: [
      { type: 'mediafile', id: 'pulled-copy', attributes: { offlineId: 'k1' } },
      { type: 'mediafile', id: 'other', attributes: {} },
    ],
  };
  const memory = {
    keyMap,
    cache: { getRecordsSync: (type: string) => records[type] ?? [] },
  } as unknown as Parameters<typeof createMemoryResolver>[0];

  it('keeps a record the server knows', () => {
    const r = createMemoryResolver(memory);
    expect(r.resolve({ type: 'mediafile', id: 'local-on-server' })).toEqual({
      type: 'mediafile',
      id: 'local-on-server',
    });
  });

  it('maps a local id to the pulled record carrying it as offlineId', () => {
    const r = createMemoryResolver(memory);
    expect(r.resolve({ type: 'mediafile', id: 'k1' })).toEqual({
      type: 'mediafile',
      id: 'pulled-copy',
    });
  });

  it('returns undefined for a record only this device has', () => {
    const r = createMemoryResolver(memory);
    expect(r.resolve({ type: 'mediafile', id: 'k2' })).toBeUndefined();
    expect(r.resolve({ type: 'comment', id: 'c9' })).toBeUndefined();
  });
});
