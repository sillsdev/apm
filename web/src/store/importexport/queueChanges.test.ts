import { RecordSchema } from '@orbit/records';
import type { RecordIdentity, RecordOperation } from '@orbit/records';
import type { Task } from '@orbit/core';
import { collectQueueChanges, type QueueChange } from './queueChanges';

const schema = new RecordSchema({
  models: {
    project: {
      keys: { remoteId: {} },
      attributes: { name: { type: 'string' } },
      relationships: {
        plans: { kind: 'hasMany', type: 'plan', inverse: 'project' },
      },
    },
    plan: {
      keys: { remoteId: {} },
      attributes: { name: { type: 'string' } },
      relationships: {
        project: { kind: 'hasOne', type: 'project', inverse: 'plans' },
      },
    },
    section: {
      keys: { remoteId: {} },
      attributes: {
        name: { type: 'string' },
        sequencenum: { type: 'number' },
      },
      relationships: {
        plan: { kind: 'hasOne', type: 'plan' },
        passages: { kind: 'hasMany', type: 'passage', inverse: 'section' },
        editors: { kind: 'hasMany', type: 'user' },
      },
    },
    passage: {
      keys: { remoteId: {} },
      attributes: {
        reference: { type: 'string' },
        state: { type: 'string' },
        sequencenum: { type: 'number' },
      },
      relationships: {
        section: { kind: 'hasOne', type: 'section', inverse: 'passages' },
      },
    },
    user: {
      keys: { remoteId: {} },
      attributes: { givenName: { type: 'string' } },
    },
    activitystate: {
      keys: { remoteId: {} },
      attributes: { state: { type: 'string' } },
    },
  },
});

/** Server ids the keyMap knows: the rows the server already has. */
const remote: Record<string, string> = {
  'project:p1': '101',
  'plan:pl1': '201',
  'section:s1': '301',
  'passage:ps1': '401',
  'passage:ps2': '402',
  'user:u1': '7',
};
const lookup = {
  schema,
  serverId: (r: RecordIdentity) => remote[`${r.type}:${r.id}`],
};

const id = (type: string, i: string): RecordIdentity => ({ type, id: i });
const one = (type: string, i: string | null) => ({
  data: i === null ? null : id(type, i),
});

let next = 0;
const task = (...operations: RecordOperation[]): Task => ({
  type: 'update',
  data: { id: `t${++next}`, operations, options: {} },
});

const collect = (...tasks: Task[]) => collectQueueChanges(tasks, lookup);

const change = (changes: QueueChange[], type: string, i: string) =>
  changes.find((c) => c.record.type === type && c.record.id === i);

beforeEach(() => {
  next = 0;
});

describe('collectQueueChanges', () => {
  it('returns nothing for an empty queue', () => {
    expect(collect()).toEqual({ changes: [], taskIds: [], complete: true });
  });

  it('maps addRecord of a record the server lacks to a new row', () => {
    const { changes, taskIds } = collect(
      task({
        op: 'addRecord',
        record: {
          type: 'passage',
          id: 'new-ps',
          attributes: { reference: '1:1', sequencenum: 1 },
          relationships: { section: one('section', 's1') },
        },
      })
    );
    expect(changes).toEqual([
      {
        record: id('passage', 'new-ps'),
        serverId: undefined,
        isNew: true,
        archived: false,
        attributes: { reference: '1:1', sequencenum: 1 },
        relationships: { section: id('section', 's1') },
      },
    ]);
    expect(taskIds).toEqual(['t1']);
  });

  it('treats addRecord of a record with a server id as an existing row', () => {
    const { changes } = collect(
      task({
        op: 'addRecord',
        record: { type: 'passage', id: 'ps1', attributes: { state: 'x' } },
      })
    );
    expect(change(changes, 'passage', 'ps1')).toMatchObject({
      serverId: '401',
      isNew: false,
    });
  });

  it('keeps only the attributes updateRecord and replaceAttribute set', () => {
    const { changes } = collect(
      task({
        op: 'updateRecord',
        record: { type: 'section', id: 's1', attributes: { name: 'Renamed' } },
      }),
      task({
        op: 'replaceAttribute',
        record: id('passage', 'ps1'),
        attribute: 'state',
        value: 'transcribed',
      })
    );
    expect(change(changes, 'section', 's1')).toEqual({
      record: id('section', 's1'),
      serverId: '301',
      isNew: false,
      archived: false,
      attributes: { name: 'Renamed' },
      relationships: {},
    });
    expect(change(changes, 'passage', 'ps1')?.attributes).toEqual({
      state: 'transcribed',
    });
  });

  it('maps replaceRelatedRecord, including a cleared link', () => {
    const { changes } = collect(
      task({
        op: 'replaceRelatedRecord',
        record: id('passage', 'ps1'),
        relationship: 'section',
        relatedRecord: id('section', 'new-sec'),
      }),
      task({
        op: 'replaceRelatedRecord',
        record: id('plan', 'pl1'),
        relationship: 'project',
        relatedRecord: null,
      })
    );
    expect(change(changes, 'passage', 'ps1')?.relationships).toEqual({
      section: id('section', 'new-sec'),
    });
    expect(change(changes, 'plan', 'pl1')?.relationships).toEqual({
      project: null,
    });
  });

  it('merges every operation on one record, later ones winning', () => {
    const { changes, taskIds } = collect(
      task({
        op: 'addRecord',
        record: {
          type: 'section',
          id: 'new-sec',
          attributes: { name: 'First', sequencenum: 3 },
          relationships: { plan: one('plan', 'pl1') },
        },
      }),
      task(
        {
          op: 'updateRecord',
          record: {
            type: 'section',
            id: 'new-sec',
            attributes: { name: 'Second' },
          },
        },
        {
          op: 'replaceAttribute',
          record: id('section', 'new-sec'),
          attribute: 'name',
          value: 'Third',
        }
      )
    );
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      isNew: true,
      attributes: { name: 'Third', sequencenum: 3 },
      relationships: { plan: id('plan', 'pl1') },
    });
    expect(taskIds).toEqual(['t1', 't2']);
  });

  it('marks a removed server row archived and drops its other changes', () => {
    const { changes } = collect(
      task({
        op: 'replaceAttribute',
        record: id('passage', 'ps1'),
        attribute: 'state',
        value: 'x',
      }),
      task({ op: 'removeRecord', record: id('passage', 'ps1') })
    );
    expect(change(changes, 'passage', 'ps1')).toMatchObject({
      archived: true,
      attributes: {},
      relationships: {},
    });
  });

  it('archives a record by local id when the server may know it by offline id', () => {
    // Added by an earlier ITF: the server keeps this id as its OfflineId.
    const { changes } = collect(
      task({ op: 'removeRecord', record: id('passage', 'from-earlier-itf') })
    );
    expect(change(changes, 'passage', 'from-earlier-itf')).toMatchObject({
      archived: true,
    });
  });

  it('sends nothing for a record added and removed before it reached the server', () => {
    const { changes, taskIds } = collect(
      task({
        op: 'addRecord',
        record: { type: 'passage', id: 'gone', attributes: { reference: 'r' } },
      }),
      task({
        op: 'replaceAttribute',
        record: id('passage', 'gone'),
        attribute: 'state',
        value: 'x',
      }),
      task({ op: 'removeRecord', record: id('passage', 'gone') })
    );
    expect(changes).toEqual([]);
    expect(taskIds).toEqual(['t1', 't2', 't3']);
  });

  it('writes addToRelatedRecords and removeFromRelatedRecords on the hasOne side', () => {
    // The server stores a to-many link as the member's foreign key, and
    // ignores to-many relationship data.
    const { changes, taskIds } = collect(
      task({
        op: 'addToRelatedRecords',
        record: id('section', 's1'),
        relationship: 'passages',
        relatedRecord: id('passage', 'new-ps'),
      }),
      task({
        op: 'removeFromRelatedRecords',
        record: id('project', 'p1'),
        relationship: 'plans',
        relatedRecord: id('plan', 'pl1'),
      })
    );
    expect(change(changes, 'passage', 'new-ps')?.relationships).toEqual({
      section: id('section', 's1'),
    });
    expect(change(changes, 'plan', 'pl1')?.relationships).toEqual({
      project: null,
    });
    expect(change(changes, 'section', 's1')).toBeUndefined();
    expect(taskIds).toEqual(['t1', 't2']);
  });

  it('can not carry replaceRelatedRecords, as removed members are unknown', () => {
    const { changes, complete, uncarried } = collect(
      task({
        op: 'replaceRelatedRecords',
        record: id('section', 's1'),
        relationship: 'passages',
        relatedRecords: [id('passage', 'ps1'), id('passage', 'ps2')],
      })
    );
    expect(change(changes, 'passage', 'ps2')?.relationships).toEqual({
      section: id('section', 's1'),
    });
    expect(complete).toBe(false);
    expect(uncarried).toEqual({ op: 'replaceRelatedRecords', type: 'section' });
  });

  it('links hasMany data in a new record through the inverse', () => {
    const { changes, taskIds } = collect(
      task({
        op: 'addRecord',
        record: {
          type: 'section',
          id: 'new-sec',
          attributes: { name: 'S' },
          relationships: { passages: { data: [id('passage', 'ps2')] } },
        },
      })
    );
    expect(change(changes, 'section', 'new-sec')?.relationships).toEqual({});
    expect(change(changes, 'passage', 'ps2')?.relationships).toEqual({
      section: id('section', 'new-sec'),
    });
    expect(taskIds).toEqual(['t1']);
  });

  it('leaves out a to-many list the server does not store, on an existing record', () => {
    // The sheet's section save writes the whole record, passages included
    // (useSheetLocalSave). The server has no section passages; a per-item
    // PATCH has it dropped (AllowUnknownFieldsInRequestBody).
    const { changes, complete } = collect(
      task({
        op: 'updateRecord',
        record: {
          type: 'section',
          id: 's1',
          attributes: { name: 'Renamed' },
          relationships: {
            plan: one('plan', 'pl1'),
            passages: { data: [id('passage', 'ps1'), id('passage', 'ps2')] },
          },
        },
      })
    );
    expect(complete).toBe(true);
    expect(change(changes, 'section', 's1')).toMatchObject({
      attributes: { name: 'Renamed' },
      relationships: { plan: id('plan', 'pl1') },
    });
    expect(change(changes, 'passage', 'ps1')).toBeUndefined();
    expect(change(changes, 'passage', 'ps2')).toBeUndefined();
  });

  it('can not carry a to-many list the server stores, on an existing record', () => {
    const { complete, uncarried } = collect(
      task({
        op: 'updateRecord',
        record: {
          type: 'project',
          id: 'p1',
          relationships: { plans: { data: [id('plan', 'pl1')] } },
        },
      })
    );
    expect(complete).toBe(false);
    expect(uncarried).toEqual({ op: 'updateRecord', type: 'project' });
  });

  it('can not carry a to-many link with no hasOne side', () => {
    const { complete } = collect(
      task({
        op: 'addToRelatedRecords',
        record: id('section', 's1'),
        relationship: 'editors',
        relatedRecord: id('user', 'u1'),
      })
    );
    expect(complete).toBe(false);
  });

  it('can not carry a table the server does not import', () => {
    const { complete, uncarried } = collect(
      task(
        {
          op: 'replaceAttribute',
          record: id('activitystate', 'a1'),
          attribute: 'state',
          value: 'x',
        },
        {
          op: 'replaceAttribute',
          record: id('passage', 'ps1'),
          attribute: 'state',
          value: 'y',
        }
      )
    );
    expect(complete).toBe(false);
    expect(uncarried).toEqual({
      op: 'replaceAttribute',
      type: 'activitystate',
    });
  });

  it('carries a user profile change', () => {
    const { changes, taskIds, complete } = collect(
      task({
        op: 'replaceAttribute',
        record: id('user', 'u1'),
        attribute: 'givenName',
        value: 'Ann',
      })
    );
    expect(change(changes, 'user', 'u1')).toMatchObject({
      serverId: '7',
      archived: false,
    });
    expect(taskIds).toEqual(['t1']);
    expect(complete).toBe(true);
  });

  it.each([
    ['a new user', { op: 'addRecord', record: { type: 'user', id: 'u-new' } }],
    ['a removed user', { op: 'removeRecord', record: id('user', 'u1') }],
  ])('can not carry %s', (_name, op) => {
    expect(collect(task(op as RecordOperation)).complete).toBe(false);
  });

  it('uses the server id a replaceKey sets', () => {
    const { changes, taskIds } = collect(
      task({
        op: 'addRecord',
        record: { type: 'passage', id: 'k', attributes: { reference: 'r' } },
      }),
      task({
        op: 'replaceKey',
        record: id('passage', 'k'),
        key: 'remoteId',
        value: '999',
      })
    );
    expect(change(changes, 'passage', 'k')).toMatchObject({
      serverId: '999',
      isNew: false,
    });
    expect(taskIds).toEqual(['t1', 't2']);
  });

  it('skips tasks it can not read: a query shares the queue', () => {
    const { changes, taskIds, complete } = collect(
      { type: 'query', data: { id: 'q1' } },
      { type: 'update', data: 'nonsense' }
    );
    expect(changes).toEqual([]);
    expect(taskIds).toEqual([]);
    expect(complete).toBe(true);
  });

  it('can not carry an operation it does not know', () => {
    const { complete, uncarried } = collect({
      type: 'update',
      data: { id: 'bad', operations: [{ op: 'nope' }] },
    });
    expect(complete).toBe(false);
    expect(uncarried).toEqual({ op: 'nope', type: 'unknown' });
  });
});

// Decision 2026-12-18: the ITF carries the whole queue or nothing.
describe('collectQueueChanges: all or nothing (TT-7904)', () => {
  const rename = (i: string, name: string) =>
    task({
      op: 'replaceAttribute',
      record: id('section', i),
      attribute: 'name',
      value: name,
    });
  const replacePassages = () =>
    task({
      op: 'replaceRelatedRecords',
      record: id('section', 's1'),
      relationship: 'passages',
      relatedRecords: [id('passage', 'ps1')],
    });

  it('is complete when every task is carried in full', () => {
    const { taskIds, complete } = collect(rename('s1', 'A'), rename('s1', 'B'));
    expect(taskIds).toEqual(['t1', 't2']);
    expect(complete).toBe(true);
  });

  it('is not complete when one task, anywhere in the queue, is carried in part', () => {
    expect(collect(rename('s1', 'A'), replacePassages()).complete).toBe(false);
    next = 0;
    expect(collect(replacePassages(), rename('s1', 'A')).complete).toBe(false);
  });

  it('names the first operation it could not carry', () => {
    const { uncarried } = collect(
      rename('s1', 'A'),
      replacePassages(),
      task({ op: 'removeRecord', record: id('user', 'u1') })
    );
    expect(uncarried).toEqual({ op: 'replaceRelatedRecords', type: 'section' });
  });
});
