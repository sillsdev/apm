/**
 * TT-7911: when an ITF carrying queued offline edits is sent, those edits must
 * not also be replayed (no duplicates).
 * TT-7913 (R3): once a queue-built ITF is confirmed, the queued tasks it
 * carried (its taskIds) were sent and leave the queue; the rest replay.
 */
import type JSONAPISource from '@orbit/jsonapi';
import type { Task } from '@orbit/core';

const mockLogError = jest.fn();
jest.mock('./logErrorService', () => ({
  __esModule: true,
  default: (...args: unknown[]) => mockLogError(...args),
  Severity: { error: 'error' },
}));
jest.mock('../auth/bugsnagClient', () => ({ __esModule: true, default: {} }));

import { TaskQueue } from '@orbit/core';
import {
  clearQueuedEditsSentByItf,
  ignoreRemovedFromQueue,
  holdRemoteQueue,
  holdRemoteQueueUntilReconnect,
  isRemoteQueueHeld,
  queuedTaskId,
  releaseRemoteQueueOnReconnect,
} from './itfQueue';

const update = (
  id: string,
  operations: Array<Record<string, unknown>>
): Task => ({ type: 'update', data: { id, operations } });

const renameTeam = update('t-org', [
  {
    op: 'updateRecord',
    record: { type: 'organization', id: 'o1', attributes: { name: 'x' } },
  },
]);
const editPassage = update('t-passage', [
  { op: 'replaceAttribute', record: { type: 'passage', id: 'p1' } },
]);
const addSection = update('t-section', [
  { op: 'addRecord', record: { type: 'section', id: 's1' } },
]);

class FakeQueue {
  autoProcess = true;
  tasks: Task[];
  reified = Promise.resolve();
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
  get currentProcessor() {
    return undefined;
  }
  shift = jest.fn(async () => this.tasks.shift());
  push = jest.fn((task: Task) => {
    this.tasks.push(task);
    // A pushed task settles only when it is processed.
    return new Promise<void>(() => undefined);
  });
  retry = jest.fn(async () => undefined);
}

const remoteWith = (queue: FakeQueue) =>
  ({ requestQueue: queue }) as unknown as JSONAPISource;

describe('queuedTaskId (TT-7913)', () => {
  it('reads the transform id, or nothing for a malformed persisted task', () => {
    expect(queuedTaskId(editPassage)).toBe('t-passage');
    expect(queuedTaskId({ type: 'update' })).toBeUndefined();
    expect(queuedTaskId({ type: 'update', data: { id: '' } })).toBeUndefined();
    expect(queuedTaskId({ type: 'query', data: null })).toBeUndefined();
  });
});

describe('clearQueuedEditsSentByItf (TT-7913)', () => {
  beforeEach(() => mockLogError.mockClear());

  it('removes every task when the ITF carried them all', async () => {
    const queue = new FakeQueue([editPassage, renameTeam]);
    await clearQueuedEditsSentByItf(remoteWith(queue), ['t-passage', 't-org']);
    expect(queue.entries).toEqual([]);
    expect(queue.push).not.toHaveBeenCalled();
    // It never sends anything itself.
    expect(queue.retry).not.toHaveBeenCalled();
    expect(queue.autoProcess).toBe(true);
  });

  it('removes exactly the named tasks and keeps the rest in order', async () => {
    const queue = new FakeQueue([editPassage, renameTeam, addSection]);
    await clearQueuedEditsSentByItf(remoteWith(queue), [
      't-passage',
      't-section',
    ]);
    // A task the ITF could not carry, or one queued after it was built, replays.
    expect(queue.entries).toEqual([renameTeam]);
  });

  it('keeps a task with no id, which the ITF cannot have named', async () => {
    const malformed: Task = { type: 'update' };
    const queue = new FakeQueue([editPassage, malformed]);
    await clearQueuedEditsSentByItf(remoteWith(queue), ['t-passage']);
    expect(queue.entries).toEqual([malformed]);
  });

  it('leaves the queue alone when none of it was sent', async () => {
    const queue = new FakeQueue([renameTeam]);
    await clearQueuedEditsSentByItf(remoteWith(queue), ['t-passage']);
    expect(queue.shift).not.toHaveBeenCalled();
    expect(queue.entries).toEqual([renameTeam]);
  });

  it('leaves an empty queue alone', async () => {
    const queue = new FakeQueue([]);
    await clearQueuedEditsSentByItf(remoteWith(queue), ['t-passage']);
    expect(queue.shift).not.toHaveBeenCalled();
  });

  it('keeps autoProcess off when the queue is held', async () => {
    const queue = new FakeQueue([editPassage, renameTeam]);
    const release = holdRemoteQueue(remoteWith(queue));
    await clearQueuedEditsSentByItf(remoteWith(queue), ['t-passage']);
    expect(queue.autoProcess).toBe(false);
    release();
    expect(queue.autoProcess).toBe(true);
  });

  it('reports a failed removal instead of throwing', async () => {
    const queue = new FakeQueue([editPassage, renameTeam]);
    queue.shift.mockRejectedValueOnce(new Error('settling'));
    await expect(
      clearQueuedEditsSentByItf(remoteWith(queue), ['t-passage'])
    ).resolves.toBeUndefined();
    expect(mockLogError).toHaveBeenCalled();
  });

  it('does nothing without a remote', async () => {
    await expect(
      clearQueuedEditsSentByItf(undefined, ['t-passage'])
    ).resolves.toBeUndefined();
  });
});

describe('holdRemoteQueue (TT-7911)', () => {
  it('stops the queue sending until released', () => {
    const queue = new FakeQueue([editPassage]);
    expect(isRemoteQueueHeld()).toBe(false);
    const release = holdRemoteQueue(remoteWith(queue));
    expect(isRemoteQueueHeld()).toBe(true);
    expect(queue.autoProcess).toBe(false);
    release();
    expect(isRemoteQueueHeld()).toBe(false);
    expect(queue.autoProcess).toBe(true);
  });

  it('can be released more than once', () => {
    const queue = new FakeQueue([]);
    const release = holdRemoteQueue(remoteWith(queue));
    release();
    release();
    expect(isRemoteQueueHeld()).toBe(false);
    expect(queue.autoProcess).toBe(true);
  });

  it('holds even without a remote, so retries stay blocked', () => {
    const release = holdRemoteQueue(undefined);
    expect(isRemoteQueueHeld()).toBe(true);
    release();
    expect(isRemoteQueueHeld()).toBe(false);
  });

  it('stays held until every holder releases (disconnect hold + ITF)', () => {
    const queue = new FakeQueue([editPassage]);
    const releaseDisconnect = holdRemoteQueue(remoteWith(queue));
    const releaseItf = holdRemoteQueue(remoteWith(queue));
    releaseDisconnect();
    // The other holder's release must not undo the ITF's hold.
    expect(isRemoteQueueHeld()).toBe(true);
    expect(queue.autoProcess).toBe(false);
    releaseDisconnect();
    expect(isRemoteQueueHeld()).toBe(true);
    releaseItf();
    expect(isRemoteQueueHeld()).toBe(false);
    expect(queue.autoProcess).toBe(true);
  });
});

describe('holdRemoteQueueUntilReconnect (TT-7911)', () => {
  afterEach(() => releaseRemoteQueueOnReconnect());

  it('holds once however many disconnects are seen, and one reconnect releases', () => {
    const queue = new FakeQueue([editPassage]);
    holdRemoteQueueUntilReconnect(remoteWith(queue));
    holdRemoteQueueUntilReconnect(remoteWith(queue));
    expect(isRemoteQueueHeld()).toBe(true);
    expect(queue.autoProcess).toBe(false);
    releaseRemoteQueueOnReconnect();
    expect(isRemoteQueueHeld()).toBe(false);
    expect(queue.autoProcess).toBe(true);
  });

  it('a later disconnect with a recreated remote holds that queue too', () => {
    const before = new FakeQueue([editPassage]);
    const after = new FakeQueue([editPassage]);
    holdRemoteQueueUntilReconnect(remoteWith(before));
    holdRemoteQueueUntilReconnect(remoteWith(after));
    expect(after.autoProcess).toBe(false);
    expect(before.autoProcess).toBe(false);
    releaseRemoteQueueOnReconnect();
    expect(isRemoteQueueHeld()).toBe(false);
    expect(after.autoProcess).toBe(true);
  });

  it('a reconnect with no disconnect hold changes nothing', () => {
    const queue = new FakeQueue([editPassage]);
    const releaseItf = holdRemoteQueue(remoteWith(queue));
    releaseRemoteQueueOnReconnect();
    expect(isRemoteQueueHeld()).toBe(true);
    releaseItf();
    expect(isRemoteQueueHeld()).toBe(false);
  });
});

/**
 * TT-7913 (TT-7909 finding 4): removing the tasks an ITF sent must not leave
 * one unhandled rejection per task (Bugsnag keeps only 10 events a session,
 * so they hid every real error after a catch-up). Runs Orbit's own TaskQueue.
 */
describe('removing sent tasks from a real TaskQueue (TT-7913)', () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => unhandled.push(reason);
  beforeEach(() => {
    unhandled.length = 0;
    mockLogError.mockClear();
    process.on('unhandledRejection', onUnhandled);
  });
  afterEach(() => {
    process.off('unhandledRejection', onUnhandled);
  });
  const settle = () => new Promise((r) => setTimeout(r, 20));

  /** Tasks restored from the bucket after a restart: nothing handles their
   *  promises, which is where TaskQueue#clear's rejections went unhandled. */
  const realQueue = (ids: string[]) => {
    const stored = new Map<string, unknown>([
      ['remote-requests', ids.map((id) => update(id, []))],
    ]);
    const bucket = {
      getItem: async (key: string) => stored.get(key),
      setItem: async (key: string, value: unknown) => {
        stored.set(key, value);
      },
      removeItem: async (key: string) => {
        stored.delete(key);
      },
    };
    return new TaskQueue(
      { perform: () => new Promise(() => undefined) },
      {
        name: 'remote-requests',
        bucket: bucket as never,
        autoProcess: false,
      }
    );
  };

  it('leaves no unhandled rejection for the tasks it removes', async () => {
    const queue = realQueue(['t1', 't2', 't3']);
    await queue.reified;
    await clearQueuedEditsSentByItf(
      { requestQueue: queue } as unknown as JSONAPISource,
      ['t1', 't3']
    );
    await settle();
    expect(queue.entries.map(queuedTaskId)).toEqual(['t2']);
    expect(unhandled).toEqual([]);
    expect(mockLogError).not.toHaveBeenCalled();
  });

  it('lets the remote-update strategy ignore a removed task, but not a real error', async () => {
    const queue = realQueue([]);
    // As JSONAPISource#update: awaits the push it made.
    const update1 = (async () => {
      await queue.push(update('t1', []));
    })().catch(ignoreRemovedFromQueue);
    await clearQueuedEditsSentByItf(
      { requestQueue: queue } as unknown as JSONAPISource,
      ['t1']
    );
    await update1;
    await settle();
    expect(unhandled).toEqual([]);
    expect(() => ignoreRemovedFromQueue(new Error('HTTP 500'))).toThrow(
      'HTTP 500'
    );
  });
});
