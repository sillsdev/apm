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
  audio,
  localTake,
  putTake,
  type Resource,
} from '../../test-helpers/queueItfFixtures';
import { buildQueueItf } from './buildQueueItf';
import * as blobStore from '../../utils/localMediaBlobStore';
import { queuedTaskId } from '../../utils/remoteQueueHold';

let memory: Memory;
const setup = async (...a: Parameters<typeof setupMemory>) => {
  memory = await setupMemory(...a);
};
const build = (tasks: Task[]) =>
  buildQueueItf({ memory, remote: queue(...tasks), sourceDate: SOURCE_DATE });

beforeEach(resetTaskIds);
afterEach(clearLocalMediaDb);

describe('buildQueueItf: local-only takes', () => {
  it('includes an Upload Pending take and a link to it with its audio', async () => {
    await setup([
      localTake('take-key', 'take.webm'),
      // A link the remote queue never carried (splitLocalOnlyOps kept it here).
      rec(
        'discussion',
        'd1',
        '601',
        { subject: 'Q' },
        {
          mediafile: one('mediafile', 'take-key'),
        }
      ),
    ]);
    await putTake('take-key', 'uploadPending');
    const itf = await build([]);
    if (!itf) throw new Error('expected an ITF');
    const { names, table, bytes } = await open(itf);
    expect(names).toEqual([
      'data/H_mediafiles.json',
      'data/I_discussions.json',
      'media/take.webm',
      'SILTranscriber',
      'SILTranscriberOffline',
      'Version',
    ]);
    const [take] = await table('data/H_mediafiles.json');
    expect(take.id).toBe('take-key');
    expect(take.attributes).toMatchObject({
      'original-file': 'take.webm',
      'content-type': 'audio/webm',
    });
    // Its local-media: url means nothing to the server; CopyMediaFile sets it.
    expect(take.attributes).not.toHaveProperty('audio-url');
    expect(take.relationships).toEqual({
      plan: { data: { type: 'plans', id: '201' } },
      passage: { data: { type: 'passages', id: '401' } },
    });
    expect(await table('data/I_discussions.json')).toEqual([
      {
        type: 'discussions',
        id: '601',
        relationships: {
          mediafile: { data: { type: 'mediafiles', id: 'take-key' } },
        },
      },
    ]);
    // CopyMediaFile finds the audio by entry Name == original-file.
    expect(await bytes('media/take.webm')).toEqual(audio);
    expect(itf.uploadPendingKeys).toEqual(['take-key']);
    expect(itf.records).toEqual(
      expect.arrayContaining([
        id('mediafile', 'take-key'),
        id('discussion', 'd1'),
      ])
    );
    expect(itf.taskIds).toEqual([]);
  });

  it('names a take by s3file when another take has the same original file', async () => {
    await setup([localTake('k1', 'take.webm'), localTake('k2', 'take.webm')]);
    await putTake('k1', 'uploadPending');
    await putTake('k2', 'uploadPending');
    const itf = await build([]);
    if (!itf) throw new Error('expected an ITF');
    const { names, table } = await open(itf);
    const media = await table('data/H_mediafiles.json');
    const entryOf = (r: Resource | undefined) =>
      String(r?.attributes?.['s3file'] ?? r?.attributes?.['original-file']);
    const first = entryOf(find(media, 'k1'));
    const second = entryOf(find(media, 'k2'));
    expect(first).not.toBe(second);
    expect(names).toEqual(
      expect.arrayContaining([`media/${first}`, `media/${second}`])
    );
  });

  it('includes a queued link to a take with its local id', async () => {
    await setup([localTake('take-key', 'take.webm')]);
    await putTake('take-key', 'uploadPending');
    const itf = await build([
      task({
        op: 'addRecord',
        record: rec(
          'discussion',
          'new-d',
          undefined,
          { subject: 'S' },
          {
            mediafile: one('mediafile', 'take-key'),
          }
        ),
      }),
    ]);
    if (!itf) throw new Error('expected an ITF');
    const discussions = await (
      await open(itf)
    ).table('data/I_discussions.json');
    expect(find(discussions, 'new-d')?.relationships).toEqual({
      mediafile: { data: { type: 'mediafiles', id: 'take-key' } },
    });
    expect(itf.taskIds).toEqual(['t1']);
  });

  it('includes a record made offline whose create waited for its take', async () => {
    // splitLocalOnlyOps holds back the whole create of a record linked to a
    // local-only take (e.g. a prompt's section resource), so the queue
    // never carried it.
    await setup([
      localTake('take-key', 'take.webm'),
      rec(
        'discussion',
        'held-d',
        undefined,
        { subject: 'Prompt' },
        { mediafile: one('mediafile', 'take-key') }
      ),
    ]);
    await putTake('take-key', 'uploadPending');
    const itf = await build([]);
    if (!itf) throw new Error('expected an ITF');
    const discussions = await (
      await open(itf)
    ).table('data/I_discussions.json');
    expect(find(discussions, 'held-d')).toMatchObject({
      attributes: { subject: 'Prompt' },
      relationships: {
        mediafile: { data: { type: 'mediafiles', id: 'take-key' } },
      },
    });
  });

  it('lists as queued at build only the tasks it checked (TT-7904)', async () => {
    await setup([localTake('take-key', 'take.webm')]);
    await putTake('take-key', 'uploadPending');
    const checked = task({
      op: 'replaceAttribute',
      record: id('passage', 'ps1'),
      attribute: 'reference',
      value: '1:2',
    });
    const late = task({
      op: 'replaceAttribute',
      record: id('passage', 'ps1'),
      attribute: 'reference',
      value: '1:3',
    });
    const remote = queue(checked);
    // A save lands while the builder reads the take's audio.
    const read = jest.spyOn(blobStore, 'getLocalMediaBlob');
    read.mockImplementationOnce(async (key) => {
      remote.requestQueue.entries.push(late);
      read.mockRestore();
      return blobStore.getLocalMediaBlob(key);
    });
    const itf = await buildQueueItf({
      memory,
      remote: remote as never,
      sourceDate: SOURCE_DATE,
    });
    if (!itf) throw new Error('expected an ITF');
    expect(itf.queuedIds).toEqual([queuedTaskId(checked)]);
  });

  it('leaves out a take whose audio is not on this device', async () => {
    await setup([
      localTake('no-blob', 'lost.webm'),
      rec(
        'discussion',
        'd1',
        '601',
        { subject: 'Q' },
        {
          mediafile: one('mediafile', 'no-blob'),
        }
      ),
    ]);
    await expect(build([])).resolves.toBeUndefined();
  });

  it('leaves out a take on a record a held-back task adds (TT-7904)', async () => {
    // t1 replaces the section's passage set: carried in part, it replays
    // after the ITF. t2 adds a passage in that section, so it is held back
    // to replay after t1, and a take on that passage must wait for it.
    const onNew = localTake('take-key', 'take.webm');
    onNew.relationships = { passage: one('passage', 'new-ps') };
    await setup([
      onNew,
      rec('passage', 'new-ps', undefined, { reference: '1:2' }),
    ]);
    await putTake('take-key', 'uploadPending');
    const itf = await build([
      task({
        op: 'replaceRelatedRecords',
        record: id('section', 's1'),
        relationship: 'passages',
        relatedRecords: [id('passage', 'ps1')],
      }),
      task({
        op: 'addRecord',
        record: rec(
          'passage',
          'new-ps',
          undefined,
          { reference: '1:2' },
          { section: one('section', 's1') }
        ),
      }),
      task({
        op: 'replaceAttribute',
        record: id('plan', 'pl1'),
        attribute: 'name',
        value: 'Plan B',
      }),
    ]);
    if (!itf) throw new Error('expected an ITF');
    const { names } = await open(itf);
    expect(names).not.toContain('data/H_mediafiles.json');
    expect(itf.uploadPendingKeys).toEqual([]);
    expect(itf.taskIds).toEqual(['t3']);
  });

  it('writes only ids and tables the server import accepts', async () => {
    await setup([
      localTake('take-key', 'take.webm'),
      rec(
        'discussion',
        'd1',
        '601',
        { subject: 'Q' },
        {
          mediafile: one('mediafile', 'take-key'),
        }
      ),
    ]);
    await putTake('take-key', 'uploadPending');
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
      task({ op: 'removeRecord', record: id('mediafile', 'mf1') }),
      task({
        op: 'replaceAttribute',
        record: id('user', 'u1'),
        attribute: 'phone',
        value: '1',
      }),
    ]);
    if (!itf) throw new Error('expected an ITF');
    const { names, table } = await open(itf);
    const serverTables = new Set([
      'users',
      'plans',
      'sections',
      'passages',
      'mediafiles',
      'discussions',
    ]);
    const isServerId = (v: string) => /^\d+$/.test(v);
    const fileIds = new Set<string>();
    const all: Resource[] = [];
    for (const name of names.filter((n) => n.startsWith('data/'))) {
      // SyncTableName: the entry name after "<letter>_", without .json.
      const m = /^data\/([A-Z])_([a-z]+)\.json$/.exec(name);
      expect(m).not.toBeNull();
      expect(serverTables.has(m?.[2] ?? '')).toBe(true);
      const rows = await table(name);
      rows.forEach((r) => fileIds.add(r.id));
      all.push(...rows);
    }
    for (const r of all) {
      // An offline row is new unless archived; a user is always a server row.
      if (r.type === 'users') expect(isServerId(r.id)).toBe(true);
      if (r.attributes?.archived) expect(isServerId(r.id)).toBe(true);
      for (const link of Object.values(r.relationships ?? {})) {
        const target = link.data.id;
        expect(isServerId(target) || fileIds.has(target)).toBe(true);
      }
    }
  });
});
