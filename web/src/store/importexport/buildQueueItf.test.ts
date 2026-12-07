/**
 * @jest-environment node
 */
// Node environment: fake-indexeddb keeps Node's native Blob through its
// structured clone (jsdom's Blob does not).
import 'fake-indexeddb/auto';

jest.mock('../../auth/bugsnagClient', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../utils/logErrorService', () => ({
  __esModule: true,
  default: jest.fn(),
  logError: jest.fn(),
  Severity: { info: 0, error: 1, retry: 2 },
}));
// Desktop path helpers read window.api at load; this suite has no window.
jest.mock('../../utils/dataPath', () => ({
  PathType: { MEDIA: 'media' },
  dataPath: async (rel: string) => rel,
}));

import type { RecordOperation } from '@orbit/records';
import type { Task } from '@orbit/core';
import type Memory from '@orbit/memory';
import {
  find,
  id,
  one,
  open,
  queue,
  rec,
  resetTaskIds,
  setup as setupMemory,
  SOURCE_DATE,
  task,
  clearLocalMediaDb,
  desktopZip,
} from '../../test-helpers/queueItfFixtures';
import { buildQueueItf } from './buildQueueItf';

let memory: Memory;
const setup = async (...a: Parameters<typeof setupMemory>) => {
  memory = await setupMemory(...a);
};
const build = (tasks: Task[]) =>
  buildQueueItf({ memory, remote: queue(...tasks), sourceDate: SOURCE_DATE });

beforeEach(resetTaskIds);
afterEach(clearLocalMediaDb);

describe('buildQueueItf', () => {
  it('returns undefined when nothing is queued and nothing is local-only', async () => {
    await setup();
    await expect(build([])).resolves.toBeUndefined();
    await expect(
      buildQueueItf({ memory, remote: undefined, sourceDate: SOURCE_DATE })
    ).resolves.toBeUndefined();
  });

  it('returns undefined when the queue nets out to nothing', async () => {
    await setup();
    const itf = await build([
      task({
        op: 'addRecord',
        record: rec('passage', 'gone', undefined, { reference: 'r' }),
      }),
      task({ op: 'removeRecord', record: id('passage', 'gone') }),
    ]);
    expect(itf).toBeUndefined();
  });

  it('writes a direct sync archive with the markers the server checks', async () => {
    await setup();
    const itf = await build([
      task({
        op: 'replaceAttribute',
        record: id('passage', 'ps1'),
        attribute: 'state',
        value: 'transcribed',
      }),
    ]);
    if (!itf) throw new Error('expected an ITF');
    const { names, text } = await open(itf);
    // IsDirectSyncArchive: markers and data/ at the root, no nested zips.
    expect(names).toEqual([
      'data/G_passages.json',
      'SILTranscriber',
      'SILTranscriberOffline',
      'Version',
    ]);
    // CheckSILTranscriber: Convert.ToDateTime of the whole entry.
    expect(await text('SILTranscriber')).toBe(SOURCE_DATE);
    expect(Number.isNaN(Date.parse(await text('SILTranscriberOffline')))).toBe(
      false
    );
    expect(await text('Version')).toBe('12');
    expect(itf.fileName).toMatch(/\.itf$/);
    expect(itf.taskIds).toEqual(['t1']);
    expect(itf.records).toEqual([id('passage', 'ps1')]);
    expect(itf.uploadPendingKeys).toEqual([]);
  });

  it('maps each operation to the resource the server imports', async () => {
    await setup();
    const itf = await build([
      task({
        op: 'addRecord',
        record: rec(
          'section',
          'new-sec',
          undefined,
          { name: 'New' },
          {
            plan: one('plan', 'pl1'),
          }
        ),
      }),
      task(
        {
          op: 'addRecord',
          record: rec(
            'passage',
            'new-ps',
            undefined,
            { reference: '2:1' },
            {
              section: one('section', 'new-sec'),
            }
          ),
        },
        {
          op: 'updateRecord',
          record: {
            type: 'passage',
            id: 'ps1',
            attributes: { state: 'transcribed' },
          },
        }
      ),
      task({ op: 'removeRecord', record: id('mediafile', 'mf1') }),
      task({
        op: 'replaceAttribute',
        record: id('section', 's1'),
        attribute: 'name',
        value: 'Renamed',
      }),
    ]);
    if (!itf) throw new Error('expected an ITF');
    const { names, table } = await open(itf);
    expect(names.filter((n) => n.startsWith('data/'))).toEqual([
      'data/F_sections.json',
      'data/G_passages.json',
      'data/H_mediafiles.json',
    ]);
    const sections = await table('data/F_sections.json');
    // A new row keeps its local id; links use the server id where there is one.
    expect(find(sections, 'new-sec')).toEqual({
      type: 'sections',
      id: 'new-sec',
      attributes: { name: 'New' },
      relationships: { plan: { data: { type: 'plans', id: '201' } } },
    });
    // An existing row: its server id, only what changed.
    expect(find(sections, '301')).toEqual({
      type: 'sections',
      id: '301',
      attributes: { name: 'Renamed' },
    });
    const passages = await table('data/G_passages.json');
    expect(find(passages, '401')).toEqual({
      type: 'passages',
      id: '401',
      attributes: { state: 'transcribed' },
    });
    // A link to a row made offline uses its local id (the server's OfflineId).
    expect(find(passages, 'new-ps')?.relationships).toEqual({
      section: { data: { type: 'sections', id: 'new-sec' } },
    });
    const media = await table('data/H_mediafiles.json');
    expect(media).toEqual([
      { type: 'mediafiles', id: '901', attributes: { archived: true } },
    ]);
    expect(itf.taskIds).toEqual(['t1', 't2', 't3', 't4']);
  });

  it('sends the whole user profile, as UpdateUsers overwrites every profile field', async () => {
    await setup();
    const op: RecordOperation = {
      op: 'replaceAttribute',
      record: id('user', 'u1'),
      attribute: 'givenName',
      value: 'Ann',
    };
    // memory.update applies an edit to memory before the remote queues it.
    await memory.sync((t) =>
      t.replaceAttribute(id('user', 'u1'), 'givenName', 'Ann')
    );
    const itf = await build([task(op)]);
    if (!itf) throw new Error('expected an ITF');
    const { table, names } = await open(itf);
    expect(names).toContain('data/A_users.json');
    const [user] = await table('data/A_users.json');
    expect(user.id).toBe('7');
    expect(user.attributes).toMatchObject({
      'given-name': 'Ann',
      'family-name': 'Smith',
      name: 'Old Smith',
      phone: '555',
    });
    // UpdateUsers skips a user whose date-updated equals the server's.
    expect(user.attributes).not.toHaveProperty('date-updated');
  });

  it('builds the same archive with the desktop zip backend', async () => {
    await setup();
    const tasks = () => [
      task({
        op: 'replaceAttribute',
        record: id('passage', 'ps1'),
        attribute: 'state',
        value: 'transcribed',
      }),
      task({ op: 'removeRecord', record: id('mediafile', 'mf1') }),
    ];
    const web = await build(tasks());
    resetTaskIds();
    const desktop = await buildQueueItf({
      memory,
      remote: queue(...tasks()),
      sourceDate: SOURCE_DATE,
      zip: desktopZip(),
    });
    if (!web || !desktop) throw new Error('expected both ITFs');
    const w = await open(web);
    const d = await open(desktop);
    expect(d.names).toEqual(w.names);
    for (const name of w.names.filter((n) => n !== 'SILTranscriberOffline'))
      expect(await d.text(name)).toBe(await w.text(name));
    expect(desktop.taskIds).toEqual(web.taskIds);
  });
});

describe('buildQueueItf: kept archive', () => {
  const passageEdit = () =>
    task({
      op: 'replaceAttribute',
      record: id('passage', 'ps1'),
      attribute: 'state',
      value: 'transcribed',
    });

  it('sends the kept archive again for the same backlog', async () => {
    await setup();
    const kept = new Map<string, { buffer: Uint8Array; fileName: string }>();
    const archives = {
      load: async (fingerprint: string) => {
        const a = kept.get(fingerprint);
        return a && { fingerprint, ...a };
      },
      save: async (a: {
        fingerprint: string;
        buffer: Uint8Array;
        fileName: string;
      }) => {
        kept.set(a.fingerprint, { buffer: a.buffer, fileName: a.fileName });
      },
    };
    const args = { memory, sourceDate: SOURCE_DATE, archives };

    const first = await buildQueueItf({
      ...args,
      remote: queue(passageEdit()),
    });
    resetTaskIds();
    const again = await buildQueueItf({
      ...args,
      remote: queue(passageEdit()),
    });

    expect(again?.buffer).toBe(first?.buffer);
    expect(again?.fileName).toBe(first?.fileName);
    expect(again?.taskIds).toEqual(['t1']);
    expect(kept.size).toBe(1);
  });

  it('still builds when the kept archive cannot be read or saved', async () => {
    await setup();
    const itf = await buildQueueItf({
      memory,
      remote: queue(passageEdit()),
      sourceDate: SOURCE_DATE,
      archives: {
        load: () => Promise.reject(new Error('blocked')),
        save: () => Promise.reject(new Error('quota')),
      },
    });

    expect(itf?.fileName).toMatch(/\.itf$/);
    expect(itf?.taskIds).toEqual(['t1']);
  });
});
