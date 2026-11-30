/**
 * TT-7913: web catch-up replays the queue in three steps around the ITF:
 * edits outside it that point at no device-only record first, then the ITF,
 * then (after the data-changes pull has brought the new records down) the
 * held-back edits, rewritten to the pulled records. Anything still
 * unresolved stays parked and is logged; nothing is dropped.
 */
const mockLogError = jest.fn();
jest.mock('./logErrorService', () => ({
  __esModule: true,
  default: (...args: unknown[]) => mockLogError(...args),
  logError: (...args: unknown[]) => mockLogError(...args),
  Severity: { error: 'error', info: 'info' },
}));
jest.mock('../auth/bugsnagClient', () => ({ __esModule: true, default: {} }));

import type JSONAPISource from '@orbit/jsonapi';
import type { Task } from '@orbit/core';
import type { RecordIdentity } from '@orbit/records';
import type { RecordResolver } from './catchUpQueue';
import { CATCH_UP_THRESHOLD } from './catchUpThreshold';
import {
  createCatchUpSteps,
  parkHeldBackForStartup,
  resumeParkedTasks,
} from './catchUpSteps';

type Listener = (...args: unknown[]) => void;

/** Enough of Orbit's TaskQueue: processing sends tasks in order. */
class FakeQueue {
  autoProcess = true;
  tasks: Task[];
  sent: Task[] = [];
  reified = Promise.resolve();
  processing = false;
  error: Error | undefined;
  failOn: Task | undefined;
  private listeners = new Map<string, Set<Listener>>();
  private store = new Map<string, unknown>();
  bucket = {
    getItem: jest.fn(async (key: string) => this.store.get(key)),
    setItem: jest.fn(async (key: string, value: unknown) => {
      this.store.set(key, JSON.parse(JSON.stringify(value)));
    }),
    removeItem: jest.fn(async (key: string) => {
      this.store.delete(key);
    }),
  };
  constructor(tasks: Task[]) {
    this.tasks = [...tasks];
  }
  get entries() {
    return this.tasks;
  }
  get length() {
    return this.tasks.length;
  }
  get empty() {
    return this.tasks.length === 0;
  }
  on(event: string, listener: Listener) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)?.add(listener);
  }
  off(event: string, listener: Listener) {
    this.listeners.get(event)?.delete(listener);
  }
  private emit(event: string, ...args: unknown[]) {
    this.listeners.get(event)?.forEach((l) => l(...args));
  }
  clear = jest.fn(async () => {
    this.tasks = [];
  });
  push = jest.fn((task: Task) => {
    this.tasks.push(task);
    return new Promise<void>(() => undefined);
  });
  process = jest.fn(async () => {
    this.processing = true;
    await Promise.resolve();
    while (this.tasks.length > 0) {
      const task = this.tasks[0];
      if (task === this.failOn) {
        this.processing = false;
        this.error = new Error('network');
        this.emit('fail', task, this.error);
        throw this.error;
      }
      this.tasks.shift();
      this.sent.push(task);
      this.emit('change');
      await Promise.resolve();
    }
    this.processing = false;
    this.emit('complete');
  });
}

const update = (id: string, operations: Array<Record<string, unknown>>) =>
  ({ type: 'update', data: { id, operations } }) as Task;
const renameTeam = update('t-org', [
  {
    op: 'replaceAttribute',
    record: { type: 'organization', id: 'o1' },
    attribute: 'name',
  },
]);
const addComment = update('t-comment', [
  { op: 'addRecord', record: { type: 'comment', id: 'c1' } },
]);
/** A section resource linked to an offline take (device-only mediafile). */
const linkTake = update('t-link', [
  {
    op: 'addRecord',
    record: {
      type: 'sectionresource',
      id: 'sr1',
      relationships: {
        mediafile: { data: { type: 'mediafile', id: 'take-key' } },
      },
    },
  },
]);
const idOf = (t: Task) => (t.data as { id: string }).id;

/** Desktop: a resource recorded offline (new mediafile, which the ITF
 *  creates) and the section resource that links to it (not in the ITF). */
const addResourceMedia = update('t-media', [
  { op: 'addRecord', record: { type: 'mediafile', id: 'm-offline' } },
]);
const linkResourceMedia = update('t-link-media', [
  {
    op: 'addRecord',
    record: {
      type: 'sectionresource',
      id: 'sr2',
      relationships: {
        mediafile: { data: { type: 'mediafile', id: 'm-offline' } },
      },
    },
  },
]);
const mediafileOf = (task: Task) =>
  (
    (task.data as { operations: unknown[] }).operations[0] as {
      record: { relationships: { mediafile: { data: RecordIdentity } } };
    }
  ).record.relationships.mediafile.data.id;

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

const remoteOf = (queue: FakeQueue) =>
  ({ requestQueue: queue }) as unknown as JSONAPISource;

const file = (records: RecordIdentity[], uploadPendingKeys: string[] = []) => ({
  buffer: new Uint8Array([1]),
  fileName: 'sync.itf',
  records,
  uploadPendingKeys,
});

const setup = (tasks: Task[], overrides = {}) => {
  const queue = new FakeQueue(tasks);
  const steps: string[] = [];
  let pulled = false;
  const deps = {
    getResolver: jest.fn(() =>
      pulled
        ? resolverFor(['o1'], { 'take-key': 'm-pulled' })
        : resolverFor(['o1'])
    ),
    countUploadPending: jest.fn(async () => 0),
    pull: jest.fn(async () => {
      steps.push('pull');
      pulled = true;
    }),
    settleUploadPending: jest.fn(async (keys: string[]) => {
      steps.push(`settle:${keys.join(',')}`);
    }),
    showReport: jest.fn((report: string | undefined) => {
      steps.push(`report:${report}`);
    }),
    ...overrides,
  };
  queue.push.mockImplementation((task: Task) => {
    steps.push(`queue:${idOf(task)}`);
    queue.tasks.push(task);
    return new Promise<void>(() => undefined);
  });
  return { queue, steps, deps, catchUp: createCatchUpSteps(deps) };
};

const parkedIn = async (queue: FakeQueue) =>
  ((await queue.bucket.getItem('catch-up-parked')) as Task[] | undefined) ?? [];

describe('web catch-up (TT-7913)', () => {
  beforeEach(() => mockLogError.mockClear());

  describe('checkDue (Q7)', () => {
    it('counts queued edits plus Upload Pending takes against N', async () => {
      const tasks = [renameTeam, addComment, linkTake];
      const below = setup(tasks, {
        countUploadPending: jest.fn(async () => CATCH_UP_THRESHOLD - 4),
      });
      const at = setup(tasks, {
        countUploadPending: jest.fn(async () => CATCH_UP_THRESHOLD - 3),
      });
      expect(await below.catchUp.checkDue(remoteOf(below.queue))).toBe(false);
      expect(await at.catchUp.checkDue(remoteOf(at.queue))).toBe(true);
    });
  });

  describe('prepareQueue (step 1)', () => {
    it('replays only edits outside the ITF that point at no device-only record', async () => {
      const { queue, catchUp } = setup([addComment, renameTeam, linkTake]);
      await catchUp.prepareQueue(remoteOf(queue), new AbortController().signal);

      expect(queue.sent).toEqual([renameTeam]);
      expect(queue.entries).toEqual([]);
      // Parked, persisted, in their original order.
      expect((await parkedIn(queue)).map(idOf)).toEqual([
        't-comment',
        't-link',
      ]);
    });

    it('leaves the queue as it is when nothing has to wait', async () => {
      const { queue, catchUp } = setup([renameTeam]);
      await catchUp.prepareQueue(remoteOf(queue), new AbortController().signal);
      expect(queue.clear).not.toHaveBeenCalled();
      expect(queue.sent).toEqual([renameTeam]);
    });

    it('rejects when a replayed edit fails, so the run falls back', async () => {
      const { queue, catchUp } = setup([renameTeam]);
      queue.failOn = renameTeam;
      await expect(
        catchUp.prepareQueue(remoteOf(queue), new AbortController().signal)
      ).rejects.toThrow('network');
    });

    it('rejects when cancelled while replaying', async () => {
      const { queue, catchUp } = setup([renameTeam]);
      const controller = new AbortController();
      queue.process.mockImplementation(() => new Promise(() => undefined));
      const run = catchUp.prepareQueue(remoteOf(queue), controller.signal);
      await new Promise((r) => setTimeout(r, 0));
      controller.abort();
      await expect(run).rejects.toMatchObject({ name: 'AbortError' });
    });
  });

  describe('settleQueue (after a confirmed import)', () => {
    it('pulls, then marks the takes Cloud-backed, then replays the held-back edit rewritten', async () => {
      const { queue, steps, catchUp, deps } = setup([
        addComment,
        renameTeam,
        linkTake,
      ]);
      const remote = remoteOf(queue);
      await catchUp.prepareQueue(remote, new AbortController().signal);
      await catchUp.settleQueue(
        remote,
        file([{ type: 'comment', id: 'c1' }], ['take-key']),
        '[]'
      );

      // Plain edit first (step 1); the carried comment is dropped; the
      // held-back link waits for the pull.
      expect(queue.sent).toEqual([renameTeam]);
      expect(steps).toEqual([
        'queue:t-org',
        'pull',
        'settle:take-key',
        'queue:t-link',
        'report:[]',
      ]);
      const [op] = (queue.entries[0].data as { operations: unknown[] })
        .operations as Array<{
        record: { relationships: { mediafile: { data: RecordIdentity } } };
      }>;
      expect(op.record.relationships.mediafile.data.id).toBe('m-pulled');
      expect(await parkedIn(queue)).toEqual([]);
      expect(deps.pull).toHaveBeenCalledTimes(1);
    });

    it('keeps an edit still pointing at a device-only record parked, and logs it', async () => {
      const { queue, catchUp } = setup([linkTake], {
        getResolver: jest.fn(() => resolverFor(['o1'])),
      });
      const remote = remoteOf(queue);
      await catchUp.prepareQueue(remote, new AbortController().signal);
      await catchUp.settleQueue(remote, file([]), undefined);

      expect(queue.entries).toEqual([]);
      expect((await parkedIn(queue)).map(idOf)).toEqual(['t-link']);
      expect(mockLogError).toHaveBeenCalledWith(
        'error',
        expect.anything(),
        expect.stringContaining('t-link')
      );
    });

    it('still settles and resumes when the pull fails', async () => {
      const { queue, steps, catchUp } = setup([renameTeam], {
        pull: jest.fn(async () => {
          throw new Error('offline again');
        }),
      });
      const remote = remoteOf(queue);
      await catchUp.prepareQueue(remote, new AbortController().signal);
      await catchUp.settleQueue(remote, file([], ['k1']), undefined);
      expect(steps).toContain('settle:k1');
      expect(mockLogError).toHaveBeenCalled();
    });
  });

  describe('restoreQueue (cancelled or failed ITF)', () => {
    it('puts parked edits back without marking any take Cloud-backed', async () => {
      const { queue, steps, catchUp } = setup([addComment, linkTake]);
      const remote = remoteOf(queue);
      await catchUp.prepareQueue(remote, new AbortController().signal);
      await catchUp.restoreQueue(remote);

      // The comment replays as before; the link still waits for its take.
      expect(queue.entries.map(idOf)).toEqual(['t-comment']);
      expect((await parkedIn(queue)).map(idOf)).toEqual(['t-link']);
      expect(steps.some((s) => s.startsWith('settle'))).toBe(false);
      expect(steps.some((s) => s.startsWith('pull'))).toBe(false);
    });
  });

  // TT-7913 desktop: no prepareQueue; the queue still holds every edit when
  // the ITF is confirmed.
  describe('settleQueue on desktop (queue not prepared)', () => {
    const pulledMedia = () => resolverFor(['o1'], { 'm-offline': 'm-server' });

    it('sends the edit linking an offline-created record only after the pull, rewritten', async () => {
      let pulled = false;
      const { queue, steps, catchUp } = setup(
        [addResourceMedia, linkResourceMedia, renameTeam],
        {
          getResolver: jest.fn(() =>
            pulled ? pulledMedia() : resolverFor(['o1'])
          ),
          pull: jest.fn(async () => {
            steps.push('pull');
            pulled = true;
          }),
        }
      );
      const remote = remoteOf(queue);
      await catchUp.settleQueue(
        remote,
        file([{ type: 'mediafile', id: 'm-offline' }]),
        undefined
      );

      // The carried mediafile is dropped, the team rename stays queued, and
      // the link goes back in only after the pull.
      expect(steps).toEqual([
        'queue:t-org',
        'pull',
        'settle:',
        'queue:t-link-media',
        'report:undefined',
      ]);
      expect(queue.entries.map(idOf)).toEqual(['t-org', 't-link-media']);
      expect(mediafileOf(queue.entries[1])).toBe('m-server');
      expect(await parkedIn(queue)).toEqual([]);
    });

    it('keeps the link parked and logged when the pull did not bring the record', async () => {
      const { queue, catchUp } = setup([addResourceMedia, linkResourceMedia]);
      await catchUp.settleQueue(
        remoteOf(queue),
        file([{ type: 'mediafile', id: 'm-offline' }]),
        undefined
      );
      expect(queue.entries).toEqual([]);
      expect((await parkedIn(queue)).map(idOf)).toEqual(['t-link-media']);
      expect(mockLogError).toHaveBeenCalledWith(
        'error',
        expect.anything(),
        expect.stringContaining('t-link-media')
      );
    });

    it('a failed ITF leaves the queue in order, the link behind its record', async () => {
      const { queue, catchUp } = setup([addResourceMedia, linkResourceMedia]);
      await catchUp.restoreQueue(remoteOf(queue));
      expect(queue.entries.map(idOf)).toEqual(['t-media', 't-link-media']);
      expect(queue.clear).not.toHaveBeenCalled();
    });
  });

  describe('parkHeldBackForStartup (desktop start with an ITF to send)', () => {
    it('drops carried edits, parks held-back ones, and keeps the rest queued', async () => {
      const queue = new FakeQueue([
        addResourceMedia,
        linkResourceMedia,
        renameTeam,
      ]);
      await parkHeldBackForStartup(
        remoteOf(queue),
        [{ type: 'mediafile', id: 'm-offline' }],
        resolverFor(['o1'])
      );
      expect(queue.entries.map(idOf)).toEqual(['t-org']);
      expect((await parkedIn(queue)).map(idOf)).toEqual(['t-link-media']);

      // After the startup import and its pull, the link goes back rewritten.
      await resumeParkedTasks(
        remoteOf(queue),
        resolverFor(['o1'], { 'm-offline': 'm-server' })
      );
      expect(queue.entries.map(idOf)).toEqual(['t-org', 't-link-media']);
      expect(mediafileOf(queue.entries[1])).toBe('m-server');
      expect(await parkedIn(queue)).toEqual([]);
    });

    it('reports a failure and changes nothing', async () => {
      const queue = new FakeQueue([linkResourceMedia]);
      queue.bucket.setItem.mockRejectedValueOnce(new Error('idb'));
      await expect(
        parkHeldBackForStartup(remoteOf(queue), [], resolverFor([]))
      ).resolves.toBeUndefined();
      expect(queue.entries).toEqual([linkResourceMedia]);
      expect(mockLogError).toHaveBeenCalled();
    });
  });

  describe('resumeParkedTasks (startup)', () => {
    it('does not queue a parked edit twice when the queue already holds it', async () => {
      const queue = new FakeQueue([renameTeam]);
      await queue.bucket.setItem('catch-up-parked', [renameTeam]);
      await resumeParkedTasks(remoteOf(queue), resolverFor(['o1']));
      expect(queue.entries.map(idOf)).toEqual(['t-org']);
      expect(await parkedIn(queue)).toEqual([]);
    });

    it('ignores a malformed stored value', async () => {
      const queue = new FakeQueue([]);
      await queue.bucket.setItem('catch-up-parked', 'garbage');
      await resumeParkedTasks(remoteOf(queue), resolverFor([]));
      expect(queue.entries).toEqual([]);
    });
  });
});
