import {
  remoteSyncOperations,
  withoutPendingFields,
} from './remoteSyncOperations';

const passage = { type: 'passage', id: 'p1' };
const mediafile = { type: 'mediafile', id: 'm1' };
const user = { type: 'user', id: 'u1' };

const updateTask = (...operations: object[]) => ({
  type: 'update',
  data: { operations },
});

const transcriptionSave = updateTask(
  { op: 'updateRecord', record: { ...mediafile, attributes: {} } },
  { op: 'addRecord', record: { type: 'passagestatechange', id: 'psc1' } }
);

const stepCompleteWrite = (value: string) =>
  updateTask({
    op: 'replaceAttribute',
    record: passage,
    attribute: 'stepComplete',
    value,
  });

const passageDiff = (value: string) => ({
  op: 'replaceAttribute',
  record: passage,
  attribute: 'stepComplete',
  value,
});

describe('remoteSyncOperations', () => {
  describe('included records', () => {
    it('drops included records the update did not touch (TT-7800 Submit)', () => {
      const included = [
        {
          op: 'updateRecord',
          record: { ...passage, attributes: { stepComplete: '{}' } },
        },
        { op: 'updateRecord', record: { ...user, attributes: {} } },
      ];
      expect(remoteSyncOperations(included, [transcriptionSave])).toEqual([]);
    });

    it('keeps updateRecord ops for records the update itself wrote', () => {
      const ops = [
        { op: 'updateRecord', record: { ...mediafile, attributes: {} } },
        { op: 'updateRecord', record: { ...passage, attributes: {} } },
      ];
      expect(remoteSyncOperations(ops, [transcriptionSave])).toEqual([ops[0]]);
    });

    it('drops every updateRecord when the update has no operations', () => {
      const ops = [{ op: 'updateRecord', record: { ...user, attributes: {} } }];
      expect(remoteSyncOperations(ops, [{ type: 'update' }])).toEqual([]);
    });
  });

  describe('records a later queued update rewrites', () => {
    it('drops a stale passage diff while a later passage write is queued (Reopen)', () => {
      // Reopen: current=false is answered while next=false is still queued.
      const ops = [passageDiff('current=false,next=true')];
      const queue = [
        stepCompleteWrite('current=false'),
        stepCompleteWrite('current=false,next=false'),
      ];
      expect(remoteSyncOperations(ops, queue)).toEqual([]);
    });

    it('drops a passage included in this write’s state-change response when a later write is queued', () => {
      // persist sends the passage and a passagestatechange in one task, so the
      // included passage counts as "own"; a later queued passage write must
      // still win over it.
      const persist = updateTask(passageDiff('current=false'), {
        op: 'addRecord',
        record: { type: 'passagestatechange', id: 'psc2' },
      });
      const includedPassage = {
        op: 'updateRecord',
        record: { ...passage, attributes: { stepComplete: 'current=false' } },
      };
      const queue = [persist, stepCompleteWrite('current=false,next=false')];
      expect(remoteSyncOperations([includedPassage], queue)).toEqual([]);
      // With nothing queued after it, the same snapshot is current and syncs.
      expect(remoteSyncOperations([includedPassage], [persist])).toEqual([
        includedPassage,
      ]);
    });

    it('keeps the last write once nothing later rewrites it', () => {
      const ops = [passageDiff('current=false,next=false')];
      expect(
        remoteSyncOperations(ops, [
          stepCompleteWrite('current=false,next=false'),
        ])
      ).toEqual(ops);
    });

    it('drops a query result for a record with a queued update', () => {
      const ops = [
        { op: 'updateRecord', record: { ...passage, attributes: {} } },
      ];
      const queue = [
        { type: 'query', data: {} },
        stepCompleteWrite('current=true'),
      ];
      expect(remoteSyncOperations(ops, queue)).toEqual([]);
    });

    it('ignores later queued queries', () => {
      const ops = [passageDiff('x')];
      const queue = [stepCompleteWrite('x'), { type: 'query', data: {} }];
      expect(remoteSyncOperations(ops, queue)).toEqual(ops);
    });

    it('always keeps key assignments and removals', () => {
      const ops = [
        { op: 'replaceKey', record: passage, key: 'remoteId', value: '7' },
        { op: 'removeRecord', record: passage },
      ];
      const queue = [transcriptionSave, stepCompleteWrite('x')];
      expect(remoteSyncOperations(ops, queue)).toEqual(ops);
    });

    it('keeps other records in the same response', () => {
      const mediaDiff = {
        op: 'replaceAttribute',
        record: mediafile,
        attribute: 'transcription',
        value: 'hello',
      };
      const ops = [mediaDiff, passageDiff('stale')];
      const queue = [transcriptionSave, stepCompleteWrite('new')];
      expect(remoteSyncOperations(ops, queue)).toEqual([mediaDiff]);
    });
  });

  describe('no filtering', () => {
    it('leaves a lone query response alone', () => {
      const ops = [
        { op: 'updateRecord', record: { ...passage, attributes: {} } },
      ];
      expect(remoteSyncOperations(ops, [{ type: 'query', data: {} }])).toEqual(
        ops
      );
    });

    it('passes everything through with an empty queue', () => {
      const ops = [passageDiff('x')];
      expect(remoteSyncOperations(ops, [])).toEqual(ops);
    });

    it('returns [] for no operations', () => {
      expect(remoteSyncOperations([], [transcriptionSave])).toEqual([]);
      expect(remoteSyncOperations(undefined, [])).toEqual([]);
    });

    it('accepts a single operation', () => {
      const op = {
        op: 'updateRecord',
        record: { ...mediafile, attributes: {} },
      };
      expect(remoteSyncOperations(op, [transcriptionSave])).toEqual([op]);
    });
  });
});

// TT-7904: the data-changes pull must not undo edits still waiting to send
// in the remote queue; other fields still come in.
describe('withoutPendingFields', () => {
  const pulledPassage = {
    op: 'updateRecord',
    record: {
      ...passage,
      attributes: { description: 'Off', reference: '1:1' },
      relationships: { section: { data: { type: 'section', id: 's1' } } },
    },
  };
  const describeAs = (value: string) =>
    updateTask({
      op: 'replaceAttribute',
      record: passage,
      attribute: 'description',
      value,
    });

  it('keeps every field when nothing waits', () => {
    expect(withoutPendingFields([pulledPassage], [])).toEqual([pulledPassage]);
  });

  it('leaves out an attribute a waiting edit sets, and keeps the rest', () => {
    expect(
      withoutPendingFields([pulledPassage], [describeAs('Final')])
    ).toEqual([
      {
        op: 'updateRecord',
        record: {
          ...passage,
          attributes: { reference: '1:1' },
          relationships: pulledPassage.record.relationships,
        },
      },
    ]);
  });

  it('leaves out the fields of a waiting whole-record update', () => {
    const sheetSave = updateTask({
      op: 'updateRecord',
      record: {
        ...passage,
        attributes: { description: 'Final' },
        relationships: { section: { data: { type: 'section', id: 's2' } } },
      },
    });
    expect(withoutPendingFields([pulledPassage], [sheetSave])).toEqual([
      {
        op: 'updateRecord',
        record: { ...passage, attributes: { reference: '1:1' } },
      },
    ]);
  });

  it('drops a single-field op on a field a waiting edit sets', () => {
    const pulled = [
      passageDiff('{}'),
      {
        op: 'replaceAttribute',
        record: passage,
        attribute: 'description',
        value: 'Off',
      },
    ];
    expect(withoutPendingFields(pulled, [describeAs('Final')])).toEqual([
      passageDiff('{}'),
    ]);
  });

  it('drops a related-record op on a relationship a waiting edit sets', () => {
    const relate = (id: string) => ({
      op: 'replaceRelatedRecord',
      record: passage,
      relationship: 'section',
      relatedRecord: { type: 'section', id },
    });
    expect(
      withoutPendingFields([relate('s1')], [updateTask(relate('s2'))])
    ).toEqual([]);
  });

  it('ignores other records and query tasks', () => {
    const other = {
      ...pulledPassage,
      record: { ...pulledPassage.record, id: 'p2' },
    };
    expect(
      withoutPendingFields(
        [other],
        [describeAs('Final'), { type: 'query', data: {} }]
      )
    ).toEqual([other]);
  });
});

// TT-7904: a desktop start replays the queue before it sends a due snapshot
// ITF. The device holds the Work Offline edits, which are newer than the
// queued ones the replies describe (offline-sync-rules C3).
describe('remoteSyncOperations while the device copy is newer', () => {
  const newer = { deviceCopyNewer: true };

  it('drops the data of a reply to a queued write', () => {
    const ops = [
      { op: 'updateRecord', record: { ...passage, attributes: {} } },
      passageDiff('old'),
    ];
    expect(
      remoteSyncOperations(ops, [stepCompleteWrite('old')], newer)
    ).toEqual([]);
  });

  it('keeps the server id a create is given, and removals', () => {
    const ops = [
      { op: 'replaceKey', record: passage, key: 'remoteId', value: '7' },
      { op: 'updateRecord', record: { ...passage, attributes: {} } },
      { op: 'removeRecord', record: mediafile },
    ];
    expect(remoteSyncOperations(ops, [stepCompleteWrite('x')], newer)).toEqual([
      ops[0],
      ops[2],
    ]);
  });

  it('leaves a query result alone', () => {
    const ops = [{ op: 'updateRecord', record: { ...user, attributes: {} } }];
    const queue = [{ type: 'query', data: {} }];
    expect(remoteSyncOperations(ops, queue, newer)).toEqual(ops);
  });
});
