import {
  RecordKeyMap,
  type InitializedRecord,
  type RecordOperation,
  type RecordTransform,
} from '@orbit/records';
import type Memory from '@orbit/memory';
import {
  heldOpsToReplay,
  isLocalOnlyMediafile,
  resolveMediafileIdForServer,
  resolvePendingRecordForServer,
  splitLocalOnlyOps,
} from './localOnlyMedia';

const media = (
  id: string,
  audioUrl: string,
  offlineId?: string
): InitializedRecord => ({
  type: 'mediafile',
  id,
  attributes: { audioUrl, ...(offlineId ? { offlineId } : {}) },
});

const setup = (records: InitializedRecord[] = []) => {
  const keyMap = new RecordKeyMap();
  const byId = new Map(records.map((r) => [`${r.type}:${r.id}`, r]));
  const memory = {
    keyMap,
    cache: {
      getRecordSync: ({ type, id }: { type: string; id: string }) =>
        byId.get(`${type}:${id}`),
      getRecordsSync: (type: string) => records.filter((r) => r.type === type),
    },
  } as unknown as Memory;
  return { memory, keyMap };
};

const tx = (operations: RecordOperation[]): RecordTransform => ({
  id: 'tx1',
  operations,
  options: {},
});

describe('isLocalOnlyMediafile', () => {
  it('is true for a local-media record with no server id', () => {
    const { memory } = setup([media('k1', 'local-media:k1')]);
    expect(isLocalOnlyMediafile(memory, 'k1')).toBe(true);
  });

  it('is false once the record has a server id', () => {
    const { memory, keyMap } = setup([media('k1', 'local-media:k1')]);
    keyMap.pushRecord({ type: 'mediafile', id: 'k1', keys: { remoteId: '9' } });
    expect(isLocalOnlyMediafile(memory, 'k1')).toBe(false);
  });

  it('is false for a normal cloud mediafile', () => {
    const { memory } = setup([media('m1', 'https://s3/x.ogg')]);
    expect(isLocalOnlyMediafile(memory, 'm1')).toBe(false);
  });
});

describe('splitLocalOnlyOps', () => {
  it('keeps the create transform of a local-only take off the server', () => {
    const { memory } = setup();
    const add = {
      op: 'addRecord',
      record: media('k1', 'local-media:k1'),
    } as RecordOperation;
    const link = {
      op: 'replaceRelatedRecord',
      record: { type: 'mediafile', id: 'k1' },
      relationship: 'passage',
      relatedRecord: { type: 'passage', id: 'p1' },
    } as RecordOperation;

    expect(splitLocalOnlyOps(memory, tx([add, link])).toSend).toBeUndefined();
  });

  it('sends a normal transform unchanged', () => {
    const { memory } = setup([media('m1', 'https://s3/x.ogg')]);
    const t = tx([
      {
        op: 'replaceAttribute',
        record: { type: 'mediafile', id: 'm1' },
        attribute: 'transcription',
        value: 'x',
      } as RecordOperation,
    ]);
    expect(splitLocalOnlyOps(memory, t).toSend).toBe(t);
  });

  it('strips only the local-only ops and keeps the transform id', () => {
    const { memory } = setup([media('k1', 'local-media:k1')]);
    const passageOp = {
      op: 'replaceAttribute',
      record: { type: 'passage', id: 'p1' },
      attribute: 'state',
      value: 'x',
    } as RecordOperation;
    const { toSend } = splitLocalOnlyOps(
      memory,
      tx([
        {
          op: 'replaceAttribute',
          record: { type: 'mediafile', id: 'k1' },
          attribute: 'segments',
          value: '{}',
        } as RecordOperation,
        passageOp,
      ])
    );
    expect(toSend?.id).toBe('tx1');
    expect(toSend?.operations).toEqual([passageOp]);
  });

  it('holds an edit to a local-only take for replay instead of losing it', () => {
    const { memory } = setup([media('k1', 'local-media:k1')]);
    const edit = {
      op: 'replaceAttribute',
      record: { type: 'mediafile', id: 'k1' },
      attribute: 'transcription',
      value: 'offline words',
    } as RecordOperation;
    const split = splitLocalOnlyOps(memory, tx([edit]));
    expect(split.toSend).toBeUndefined();
    expect(split.held).toEqual([{ take: 'k1', op: edit }]);
  });

  it('reports removed local-only takes so their blobs are discarded', () => {
    const { memory } = setup([media('k1', 'local-media:k1')]);
    const split = splitLocalOnlyOps(
      memory,
      tx([
        {
          op: 'removeRecord',
          record: { type: 'mediafile', id: 'k1' },
        } as RecordOperation,
      ])
    );
    expect(split.toSend).toBeUndefined();
    expect(split.removedLocalOnly).toEqual(['k1']);
  });

  it('holds back links from other records to a local-only take', () => {
    const { memory } = setup([media('k1', 'local-media:k1')]);
    const link = {
      op: 'replaceRelatedRecord',
      record: { type: 'sectionresource', id: 's1' },
      relationship: 'mediafile',
      relatedRecord: { type: 'mediafile', id: 'k1' },
    } as RecordOperation;
    const split = splitLocalOnlyOps(memory, tx([link]));
    expect(split.toSend).toBeUndefined();
    expect(split.held).toEqual([{ take: 'k1', op: link }]);
  });

  it('holds back the whole create of a record that links to a local-only take', () => {
    // e.g. a prompt recorded offline: its section resource is only
    // complete with the take, so none of it goes until the take does.
    const { memory } = setup([media('k1', 'local-media:k1')]);
    const sr = { type: 'sectionresource', id: 's1' };
    const add = {
      op: 'addRecord',
      record: { ...sr, attributes: { sequenceNum: 0 } },
    } as RecordOperation;
    const toSection = {
      op: 'replaceRelatedRecord',
      record: sr,
      relationship: 'section',
      relatedRecord: { type: 'section', id: 'sec1' },
    } as RecordOperation;
    const toTake = {
      op: 'replaceRelatedRecord',
      record: sr,
      relationship: 'mediafile',
      relatedRecord: { type: 'mediafile', id: 'k1' },
    } as RecordOperation;
    const other = {
      op: 'replaceAttribute',
      record: { type: 'passage', id: 'p1' },
      attribute: 'state',
      value: 'done',
    } as RecordOperation;

    const split = splitLocalOnlyOps(
      memory,
      tx([add, toSection, toTake, other])
    );

    expect(split.toSend?.operations).toEqual([other]);
    expect(split.held).toEqual([
      { take: 'k1', op: add },
      { take: 'k1', op: toSection },
      { take: 'k1', op: toTake },
    ]);
  });
});

describe('resolveMediafileIdForServer', () => {
  it('passes server ids through', () => {
    const { memory } = setup();
    expect(resolveMediafileIdForServer(memory, '42')).toBe('42');
  });

  it('maps a local id to its server id', () => {
    const { memory, keyMap } = setup([media('k1', 'local-media:k1')]);
    keyMap.pushRecord({ type: 'mediafile', id: 'k1', keys: { remoteId: '7' } });
    expect(resolveMediafileIdForServer(memory, 'k1')).toBe('7');
  });

  it('returns undefined while the source take is still local-only', () => {
    const { memory } = setup([media('k1', 'local-media:k1')]);
    expect(resolveMediafileIdForServer(memory, 'k1')).toBeUndefined();
  });

  it('maps a drained take to the server row that carries its offline id', () => {
    // TT-7907: the drain sends the blob key as offlineId; the server row is
    // pulled in under its own id, so a take recorded against the local key
    // resolves through that row.
    const { memory, keyMap } = setup([
      media('k1', 'local-media:k1'),
      media('g1', 'https://s3/x.ogg', 'k1'),
    ]);
    keyMap.pushRecord({ type: 'mediafile', id: 'g1', keys: { remoteId: '7' } });
    expect(resolveMediafileIdForServer(memory, 'k1')).toBe('7');
  });

  it('still maps the key once the local copy is gone', () => {
    const { memory, keyMap } = setup([media('g1', 'https://s3/x.ogg', 'k1')]);
    keyMap.pushRecord({ type: 'mediafile', id: 'g1', keys: { remoteId: '7' } });
    expect(resolveMediafileIdForServer(memory, 'k1')).toBe('7');
  });
});

describe('heldOpsToReplay', () => {
  const edit = (id: string) =>
    ({
      op: 'replaceAttribute',
      record: { type: 'mediafile', id },
      attribute: 'segments',
      value: '{"regions":"[]"}',
    }) as RecordOperation;
  const link = (id: string) =>
    ({
      op: 'replaceRelatedRecord',
      record: { type: 'sectionresource', id: 's1' },
      relationship: 'mediafile',
      relatedRecord: { type: 'mediafile', id },
    }) as RecordOperation;
  const secRes: InitializedRecord = { type: 'sectionresource', id: 's1' };

  it('points edits and links at the server record that replaced the take', () => {
    const { memory } = setup([media('g1', 'https://s3/x.ogg', 'k1'), secRes]);
    const held = [
      { take: 'k1', op: edit('k1') },
      { take: 'k1', op: link('k1') },
    ];
    expect(heldOpsToReplay(memory, held, 'g1')).toEqual([
      edit('g1'),
      link('g1'),
    ]);
  });

  it('skips changes to records removed since, so the rest still replay', () => {
    const { memory } = setup([media('g1', 'https://s3/x.ogg', 'k1')]);
    const held = [
      { take: 'k1', op: link('k1') },
      { take: 'k1', op: edit('k1') },
    ];
    expect(heldOpsToReplay(memory, held, 'g1')).toEqual([edit('g1')]);
  });

  it('replays a whole-record update of the take as the user edits only', () => {
    const { memory } = setup([media('g1', 'https://s3/x.ogg', 'k1')]);
    const update = {
      op: 'updateRecord',
      record: {
        type: 'mediafile',
        id: 'k1',
        attributes: {
          audioUrl: 'local-media:k1',
          originalFile: 'local-media:k1',
          s3file: '',
          offlineId: '',
          resourcePassageId: -1,
          lastModifiedBy: -1,
          transcription: 'so... what he did was',
          sourceSegments: '{"start":7.08569,"end":12.14975}',
          dateUpdated: '2026-12-08T20:54:23.646Z',
        },
        relationships: {
          sourceMedia: { data: { type: 'mediafile', id: 'k0' } },
        },
      },
    } as RecordOperation;
    expect(heldOpsToReplay(memory, [{ take: 'k1', op: update }], 'g1')).toEqual(
      [
        {
          op: 'updateRecord',
          record: {
            type: 'mediafile',
            id: 'g1',
            attributes: {
              transcription: 'so... what he did was',
              sourceSegments: '{"start":7.08569,"end":12.14975}',
              dateUpdated: '2026-12-08T20:54:23.646Z',
            },
          },
        },
      ]
    );
  });

  describe('a create that waited for the take', () => {
    const add = { op: 'addRecord', record: secRes } as RecordOperation;
    const held = [
      { take: 'k1', op: add },
      { take: 'k1', op: link('k1') },
    ];

    it('is replayed when the server does not have the record yet', () => {
      const { memory } = setup([media('g1', 'https://s3/x.ogg', 'k1'), secRes]);
      expect(heldOpsToReplay(memory, held, 'g1')).toEqual([add, link('g1')]);
    });

    it('is not sent again once the record has a server id', () => {
      const { memory, keyMap } = setup([
        media('g1', 'https://s3/x.ogg', 'k1'),
        secRes,
      ]);
      keyMap.pushRecord({ ...secRes, keys: { remoteId: '55' } });
      expect(heldOpsToReplay(memory, held, 'g1')).toEqual([link('g1')]);
    });

    it('is not sent again when a pulled row carries its offline id', () => {
      // The ITF imported it; the pulled copy may not be adopted yet.
      const { memory } = setup([
        media('g1', 'https://s3/x.ogg', 'k1'),
        secRes,
        {
          type: 'sectionresource',
          id: 'pulled',
          attributes: { offlineId: 's1' },
        },
      ]);
      expect(heldOpsToReplay(memory, held, 'g1')).toEqual([link('g1')]);
    });
  });
});

describe('resolvePendingRecordForServer', () => {
  const passage = (id: string): InitializedRecord => ({
    type: 'passage',
    id,
    attributes: {},
  });

  it('names a passage added offline by its server id once it is on the server', () => {
    const { memory, keyMap } = setup([passage('p-local')]);
    keyMap.pushRecord({
      type: 'passage',
      id: 'p-local',
      keys: { remoteId: '42' },
    });

    expect(
      resolvePendingRecordForServer(memory, {
        passageId: 'p-local',
        planId: '7',
      })
    ).toEqual({ passageId: '42', planId: '7' });
  });

  it('waits while the passage added offline is not on the server yet', () => {
    const { memory } = setup([passage('p-local')]);

    expect(
      resolvePendingRecordForServer(memory, {
        passageId: 'p-local',
        planId: '7',
      })
    ).toBeUndefined();
  });

  it('names the source take by its server id, and waits while it is local-only', () => {
    const { memory, keyMap } = setup([
      media('k1', 'local-media:k1'),
      media('k2', 'local-media:k2'),
    ]);
    keyMap.pushRecord({ type: 'mediafile', id: 'k2', keys: { remoteId: '9' } });

    expect(
      resolvePendingRecordForServer(memory, { sourceMediaId: 'k1' })
    ).toBeUndefined();
    expect(
      resolvePendingRecordForServer(memory, { sourceMediaId: 'k2' })
    ).toEqual({ sourceMediaId: '9' });
  });
});
