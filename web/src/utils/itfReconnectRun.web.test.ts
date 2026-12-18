/** TT-7913: web reconnect runs catch-up via the TT-7911 runner at a backlog of
 * N, per-item replay below; webCatchUp settles a confirmed import. */
jest.mock('../../api-variable', () => ({
  API_CONFIG: { host: 'https://api.test', snagId: '' },
  OrbitNetworkErrorRetries: 5,
  isElectron: false,
}));
jest.mock('./logErrorService', () => ({
  __esModule: true,
  default: jest.fn(),
  Severity: { error: 'error' },
}));
jest.mock('../auth/bugsnagClient', () => ({ __esModule: true, default: {} }));

import type JSONAPISource from '@orbit/jsonapi';
import { TaskQueue, type Task } from '@orbit/core';
import {
  cancelItfReconnect,
  dismissItfReconnect,
  getItfReconnectStatus,
  isItfReconnectBusy,
  setItfReconnectRunner,
  startItfOnReconnect,
  subscribeItfReconnect,
  subscribeItfReconnectSettled,
  whenItfReconnectSettled,
  type ItfReconnectRunner,
  type ItfReconnectStatus,
} from './itfReconnectRun';
import type { RecordTransform } from '@orbit/records';
import {
  divertToPullBarrier,
  isPullBarrierUp,
  isRemoteQueueHeld,
} from './remoteQueueHold';
import { markNeedItfSync } from './needItfSync';
import type { ItfSyncFile } from '../store/importexport/itfSyncExport';

const update = (id: string): Task => ({
  type: 'update',
  data: { id, operations: [] },
});

/** Enough of Orbit's TaskQueue for the runner to hold and clear it. */
class FakeQueue {
  autoProcess = true;
  tasks: Task[] = [];
  reified = Promise.resolve();
  get entries() {
    return this.tasks;
  }
  get length() {
    return this.tasks.length;
  }
  get currentProcessor() {
    return undefined;
  }
  shift = jest.fn(async () => this.tasks.shift());
  push = jest.fn((task: Task) => {
    this.tasks.push(task);
    return new Promise<void>(() => undefined);
  });
  unshift = jest.fn((task: Task) => {
    this.tasks.unshift(task);
    return new Promise<void>(() => undefined);
  });
}
const queue = new FakeQueue();
const remote = { requestQueue: queue } as unknown as JSONAPISource;
const ids = () => queue.entries.map((t) => (t.data as { id: string }).id);

const itfFile = (): ItfSyncFile => ({
  buffer: new Uint8Array([1]),
  fileName: 'sync.itf',
  records: [{ type: 'comment', id: 'c1' }],
  uploadPendingKeys: ['take-key'],
  taskIds: ['t-1', 't-2'],
});

const deferred = <T>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

type MockRunner = ItfReconnectRunner & {
  [K in keyof ItfReconnectRunner]-?: jest.Mock;
};

const makeRunner = (calls: string[], overrides = {}): MockRunner => {
  const log =
    (name: string, result?: unknown) =>
    async (...args: unknown[]) => {
      calls.push(name);
      void args;
      return result;
    };
  const runner = {
    canStart: jest.fn(() => true),
    getRemote: jest.fn(() => remote),
    checkDue: jest.fn(log('checkDue', true)),
    exportItf: jest.fn(log('exportItf', itfFile())),
    uploadItf: jest.fn(log('uploadItf', '[{"type":"passage"}]')),
    settleImport: jest.fn(log('settleImport')),
    replay: jest.fn(log('replay')),
    afterSent: jest.fn(log('afterSent')),
    setBusy: jest.fn(),
    reportError: jest.fn(),
    ...overrides,
  } as unknown as MockRunner;
  setItfReconnectRunner(runner);
  return runner;
};

describe('web catch-up on reconnect (TT-7913)', () => {
  let statuses: ItfReconnectStatus[];
  let unsubscribe: () => void;

  beforeEach(() => {
    localStorage.clear();
    queue.tasks = [update('t-1'), update('t-2')];
    statuses = [];
    unsubscribe = subscribeItfReconnect(() =>
      statuses.push(getItfReconnectStatus())
    );
  });
  afterEach(async () => {
    cancelItfReconnect();
    await whenItfReconnectSettled();
    dismissItfReconnect();
    setItfReconnectRunner(undefined);
    unsubscribe();
  });

  it('below N keeps the per-item replay and shows no ITF progress', async () => {
    const calls: string[] = [];
    const runner = makeRunner(calls, {
      checkDue: jest.fn(async () => {
        calls.push('checkDue');
        return false;
      }),
    });

    expect(startItfOnReconnect({ offline: false })).toBe(true);
    await whenItfReconnectSettled();

    expect(calls).toEqual(['checkDue', 'replay']);
    expect(runner.exportItf).not.toHaveBeenCalled();
    expect(statuses).toEqual([]);
    expect(isRemoteQueueHeld()).toBe(false);
  });

  it('at N sends the ITF, settles the import, then replays the rest', async () => {
    const calls: string[] = [];
    const runner = makeRunner(calls);

    expect(startItfOnReconnect({ offline: false })).toBe(true);
    await whenItfReconnectSettled();

    expect(calls).toEqual([
      'checkDue',
      'exportItf',
      'uploadItf',
      'settleImport',
      'replay',
      'afterSent',
    ]);
    // The import's change report and the takes it carried reach the settle step.
    expect(runner.settleImport).toHaveBeenCalledWith(
      expect.objectContaining({ uploadPendingKeys: ['take-key'] }),
      '[{"type":"passage"}]'
    );
    expect(getItfReconnectStatus()).toBe('sent');
  });

  it('clears the queued edits after a confirmed import (R3)', async () => {
    makeRunner([]);
    startItfOnReconnect({ offline: false });
    await whenItfReconnectSettled();
    expect(queue.entries).toEqual([]);
  });

  it('removes only the tasks the ITF carried and keeps an edit queued during the upload', async () => {
    const upload = deferred<string>();
    makeRunner([], {
      exportItf: jest.fn(async () => ({ ...itfFile(), taskIds: ['t-1'] })),
      uploadItf: jest.fn(() => upload.promise),
    });
    startItfOnReconnect({ offline: false });
    await new Promise((r) => setTimeout(r, 0));
    void queue.push(update('t-3'));
    upload.resolve('[]');
    await whenItfReconnectSettled();
    expect(ids()).toEqual(['t-2', 't-3']);
  });

  // Devin: an older deferred edit must not overwrite a newer one.
  it('sends an edit saved during the pull after the ones saved during the upload (TT-7904)', async () => {
    // What the remote-update strategy (Sources.tsx) does with a save.
    const save = (id: string) => {
      const task = update(id);
      return isPullBarrierUp()
        ? divertToPullBarrier(task.data as RecordTransform)
        : queue.push(task);
    };
    const upload = deferred<string>();
    let queuedDuringPull: string[] = [];
    makeRunner([], {
      exportItf: jest.fn(async () => ({
        ...itfFile(),
        taskIds: ['t-1', 't-2'],
        queuedIds: ['t-1', 't-2'],
      })),
      uploadItf: jest.fn(() => upload.promise),
      settleImport: jest.fn(async () => {
        void save('t-final');
        queuedDuringPull = ids();
      }),
    });
    startItfOnReconnect({ offline: false });
    await new Promise((r) => setTimeout(r, 0));
    void save('t-draft');
    upload.resolve('[]');
    await whenItfReconnectSettled();
    expect(queuedDuringPull).toEqual([]);
    expect(ids()).toEqual(['t-draft', 't-final']);
    expect(isPullBarrierUp()).toBe(false);
  });

  it('settles the import after the release, while the run still counts as running', async () => {
    const calls: string[] = [];
    let heldDuringSettle = true;
    let busyDuringSettle = false;
    makeRunner(calls, {
      settleImport: jest.fn(async () => {
        heldDuringSettle = isRemoteQueueHeld();
        busyDuringSettle = isItfReconnectBusy();
      }),
    });
    startItfOnReconnect({ offline: false });
    await whenItfReconnectSettled();
    // The pull goes through the request queue, so it can't run held.
    expect(heldDuringSettle).toBe(false);
    // The Upload Pending drain still waits, so no ITF take goes twice.
    expect(busyDuringSettle).toBe(true);
    expect(isRemoteQueueHeld()).toBe(false);
  });

  it('finishes a settle whose pull queries through the request queue (TT-7904)', async () => {
    // A real TaskQueue: Orbit queries are tasks in the same queue as updates.
    const realQueue = new TaskQueue(
      { perform: async () => undefined },
      { autoProcess: false }
    );
    // Left behind by the ITF (carried in part): it replays per item.
    void realQueue.push(update('t-left')).catch(() => undefined);
    const realRemote = { requestQueue: realQueue } as unknown as JSONAPISource;
    makeRunner([], {
      getRemote: jest.fn(() => realRemote),
      exportItf: jest.fn(async () => ({ ...itfFile(), taskIds: [] })),
      settleImport: jest.fn(async () => {
        await realQueue.push({ type: 'query', data: {} });
      }),
    });
    startItfOnReconnect({ offline: false });
    const outcome = await Promise.race([
      whenItfReconnectSettled().then(() => 'settled'),
      new Promise((r) => setTimeout(() => r('stuck'), 1000)),
    ]);
    expect(outcome).toBe('settled');
    expect(getItfReconnectStatus()).toBe('sent');
    expect(realQueue.empty).toBe(true);
  });

  it('cancel replays the queue and marks nothing Cloud-backed', async () => {
    const calls: string[] = [];
    const upload = deferred<string>();
    const runner = makeRunner(calls, {
      uploadItf: jest.fn(() => upload.promise),
    });
    startItfOnReconnect({ offline: false });
    await new Promise((r) => setTimeout(r, 0));
    cancelItfReconnect();
    await whenItfReconnectSettled();

    expect(runner.settleImport).not.toHaveBeenCalled();
    // TT-7911's rule: nothing is cleared; the queue replays per item.
    expect(ids()).toEqual(['t-1', 't-2']);
    expect(calls.at(-1)).toBe('replay');
    expect(getItfReconnectStatus()).toBe('cancelled');
  });

  it('a failed upload replays per item and marks nothing Cloud-backed', async () => {
    const calls: string[] = [];
    const runner = makeRunner(calls, {
      uploadItf: jest.fn(async () => {
        throw new Error('network');
      }),
    });
    startItfOnReconnect({ offline: false });
    await whenItfReconnectSettled();

    expect(runner.settleImport).not.toHaveBeenCalled();
    expect(ids()).toEqual(['t-1', 't-2']);
    expect(calls.at(-1)).toBe('replay');
    expect(getItfReconnectStatus()).toBe('failed');
    expect(runner.reportError).toHaveBeenCalled();
  });

  it('an empty export replays the queue without settling', async () => {
    const calls: string[] = [];
    const runner = makeRunner(calls, {
      exportItf: jest.fn(async () => undefined),
    });
    startItfOnReconnect({ offline: false });
    await whenItfReconnectSettled();
    expect(runner.uploadItf).not.toHaveBeenCalled();
    expect(runner.settleImport).not.toHaveBeenCalled();
    expect(calls.at(-1)).toBe('replay');
  });

  it('a failed backlog count falls back to the per-item replay', async () => {
    const calls: string[] = [];
    const runner = makeRunner(calls, {
      checkDue: jest.fn(async () => {
        throw new Error('IndexedDB blocked');
      }),
    });
    startItfOnReconnect({ offline: false });
    await whenItfReconnectSettled();
    expect(runner.exportItf).not.toHaveBeenCalled();
    expect(calls).toContain('replay');
    expect(runner.reportError).toHaveBeenCalled();
  });

  // TT-7913: the Upload Pending drain waits from the reconnect edge until
  // the catch-up decision is carried out, whichever way it goes.
  it.each([
    ['below N (per item)', { checkDue: jest.fn(async () => false) }, 'idle'],
    ['an ITF that is sent', {}, 'sent'],
    [
      'a failed ITF',
      {
        uploadItf: jest.fn(async () => {
          throw new Error('network');
        }),
      },
      'failed',
    ],
  ])(
    'is busy from the edge, before checkDue answers, until %s settles',
    async (_case, overrides, outcome) => {
      const settled = jest.fn();
      const unsubscribe = subscribeItfReconnectSettled(settled);
      const due = deferred<boolean>();
      const runner = makeRunner([], overrides);
      const checkDue = runner.checkDue;
      runner.checkDue = jest.fn(async (r: JSONAPISource | undefined) => {
        await due.promise;
        return checkDue(r);
      });
      startItfOnReconnect({ offline: false });
      expect(isItfReconnectBusy()).toBe(true);
      due.resolve(true);
      await whenItfReconnectSettled();
      expect(isItfReconnectBusy()).toBe(false);
      expect(settled).toHaveBeenCalledTimes(1);
      expect(getItfReconnectStatus()).toBe(outcome);
      unsubscribe();
    }
  );

  it('needs no needItfSync flag on web, and never runs in offline mode', () => {
    makeRunner([]);
    expect(startItfOnReconnect({ offline: true })).toBe(false);
    markNeedItfSync();
    expect(startItfOnReconnect({ offline: true })).toBe(false);
  });

  it('keeps the old replay on web when no catch-up runner is registered', () => {
    expect(startItfOnReconnect({ offline: false })).toBe(false);
  });
});
