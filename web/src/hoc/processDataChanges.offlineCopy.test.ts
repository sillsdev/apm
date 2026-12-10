/**
 * TT-7913: a section and passage created on this device while offline reach
 * the server in a queue-built ITF, which keeps each local id as the row's
 * offline-id. When the data-changes pull brings those rows down, the local
 * record takes them over (keeping its local id), so there is one section and
 * one passage, the passage still points at its section, and the server id
 * maps to the local id.
 */
jest.mock('../utils/axios', () => ({ axiosGet: jest.fn() }));
jest.mock('../utils', () => ({
  logError: jest.fn(),
  Severity: { error: 'error' },
}));
jest.mock('../store', () => ({}));
jest.mock('../crud', () => {
  const { related } =
    jest.requireActual<typeof import('../crud/related')>('../crud/related');
  const { findRecord } = jest.requireActual<
    typeof import('../crud/tryFindRecord')
  >('../crud/tryFindRecord');
  const { remoteId, remoteIdGuid } =
    jest.requireActual<typeof import('../crud/remoteId')>('../crud/remoteId');
  return {
    related,
    findRecord,
    remoteId,
    remoteIdGuid,
    AcceptInvitation: jest.fn(),
    GetUser: jest.fn(),
    SetUserLanguage: jest.fn(),
  };
});
jest.mock('../crud/syncToMemory', () => ({
  pullRemoteToMemory: jest.fn().mockResolvedValue(undefined),
}));

import MemorySource from '@orbit/memory';
import {
  RecordKeyMap,
  type InitializedRecord,
  type RecordTransform,
} from '@orbit/records';
import { schema } from '../schema';
import { axiosGet } from '../utils/axios';
import { logError } from '../utils';
import { processDataChanges } from './processDataChanges';
import { findRecords } from '../crud/tryFindRecord';
import { related } from '../crud/related';
import { SYNC_WRITABLE_TYPES } from '../store/importexport/queueChanges';

const axiosGetMock = axiosGet as jest.Mock;
const rel = (type: string, id: string) => ({ data: { type, id } });

/** What this device had before the pull: a server plan, and a section and
 *  passage added while offline (no server id yet). */
async function seed(memory: MemorySource) {
  await memory.update((t) => [
    t.addRecord({
      type: 'user',
      id: 'me',
      attributes: { name: 'Me' },
      keys: { remoteId: '1' },
    }),
    t.addRecord({
      type: 'plan',
      id: 'plan-1',
      attributes: { name: 'Plan' },
      keys: { remoteId: '50' },
    }),
    t.addRecord({
      type: 'section',
      id: 'local-sec',
      attributes: { name: 'New section', sequencenum: 1 },
      relationships: { plan: rel('plan', 'plan-1') },
    }),
    t.addRecord({
      type: 'passage',
      id: 'local-pas',
      attributes: { reference: '1:1', sequencenum: 1 },
      relationships: { section: rel('section', 'local-sec') },
    }),
  ]);
}

/** The server rows as the JSON:API deserializer hands them over: new Orbit
 *  ids for server ids it has not seen, the local ids as offline-id. */
const serverSection: InitializedRecord = {
  type: 'section',
  id: 'pulled-sec',
  keys: { remoteId: '70' },
  attributes: {
    name: 'New section',
    sequencenum: 1,
    offlineId: 'local-sec',
  },
  relationships: { plan: rel('plan', 'plan-1') },
};
const serverPassage: InitializedRecord = {
  type: 'passage',
  id: 'pulled-pas',
  keys: { remoteId: '71' },
  attributes: { reference: '1:1', sequencenum: 1, offlineId: 'local-pas' },
  relationships: { section: rel('section', 'pulled-sec') },
};

const transformOf = (record: InitializedRecord): RecordTransform => ({
  id: `t-${record.id}`,
  operations: [{ op: 'updateRecord', record }],
  options: undefined,
});

async function pull(memory: MemorySource, records: InitializedRecord[]) {
  // The deserializer has put the new server ids in the keyMap.
  records.forEach((r) => memory.keyMap?.pushRecord(r));
  axiosGetMock.mockResolvedValue({
    data: {
      attributes: {
        startnext: -1,
        changes: records.map((r) => ({
          type: r.type,
          ids: [Number(r.keys?.remoteId)],
        })),
        deleted: [],
      },
    },
  });
  const query = jest.fn();
  records.forEach((r) =>
    query.mockResolvedValueOnce({ transforms: [transformOf(r)] })
  );
  const result = await processDataChanges({
    token: 't',
    api: '/api/datachanges',
    params: undefined,
    started: 0,
    coordinator: {
      getSource: (name: string) => {
        if (name === 'memory') return memory;
        if (name === 'backup') return { sync: async () => undefined };
        if (name === 'datachanges') return { query };
        return undefined;
      },
    } as never,
    user: 'me',
    errorReporter: {},
    setLanguage: jest.fn() as never,
    setDataChangeCount: jest.fn(),
  });
  if (result !== -1) {
    const logged = (logError as jest.Mock).mock.calls
      .map((call) => String(call[2]?.message ?? call[2]))
      .join('\n');
    throw new Error(`datachanges returned ${result}: ${logged}`);
  }
}

const memoryWithKeys = () =>
  new MemorySource({ schema, keyMap: new RecordKeyMap() });

describe('processDataChanges: server copies of offline-created records (TT-7913)', () => {
  beforeEach(() => (logError as jest.Mock).mockClear());

  it.each([
    ['section first', [serverSection, serverPassage]],
    ['passage first', [serverPassage, serverSection]],
  ])(
    'keeps one section and one passage, linked, when the %s',
    async (_order, records) => {
      const memory = memoryWithKeys();
      await seed(memory);

      await pull(memory, records);

      const sections = findRecords(memory, 'section');
      const passages = findRecords(memory, 'passage');
      expect(sections.map((s) => s.id)).toEqual(['local-sec']);
      expect(passages.map((p) => p.id)).toEqual(['local-pas']);
      expect(related(passages[0], 'section')).toBe('local-sec');
      expect(related(sections[0], 'plan')).toBe('plan-1');
      // The server ids now name the local records.
      expect(sections[0].keys?.remoteId).toBe('70');
      expect(passages[0].keys?.remoteId).toBe('71');
      expect(memory.keyMap?.keyToId('section', 'remoteId', '70')).toBe(
        'local-sec'
      );
      expect(memory.keyMap?.keyToId('passage', 'remoteId', '71')).toBe(
        'local-pas'
      );
    }
  );

  it('leaves a pulled row alone when no local record has its offline-id', async () => {
    const memory = memoryWithKeys();
    await seed(memory);
    const elsewhere = {
      ...serverSection,
      id: 'pulled-other',
      keys: { remoteId: '80' },
      attributes: { name: 'Made on another device', offlineId: 'not-here' },
    };

    await pull(memory, [elsewhere]);

    expect(
      findRecords(memory, 'section')
        .map((s) => s.id)
        .sort()
    ).toEqual(['local-sec', 'pulled-other']);
  });
});

describe('client schema (TT-7913)', () => {
  it('keeps offline-id on every table the queue-built ITF can create', () => {
    const missing = [...SYNC_WRITABLE_TYPES].filter(
      (type) => !schema.getModel(type).attributes?.offlineId
    );
    expect(missing).toEqual([]);
  });
});
