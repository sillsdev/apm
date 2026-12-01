/**
 * TT-7913: a desktop online start after a lost connection sends the queue
 * ITF before the remote sends anything, and clears the tasks it carried only
 * once the server confirms the import. A failure keeps the queue and the flag.
 */
jest.mock('../../../api-variable', () => ({ isElectron: true }));
const mockLogError = jest.fn();
jest.mock('../../utils/logErrorService', () => ({
  __esModule: true,
  default: (...args: unknown[]) => mockLogError(...args),
  Severity: { error: 'error' },
}));
jest.mock('../../auth/bugsnagClient', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../utils/infoMsg', () => ({ infoMsg: (e: Error) => e }));
jest.mock('../../components/shouldStartItfSyncUpload', () => ({
  hasChangeReport: (r: string) => r !== '[]',
}));
const mockBuild = jest.fn();
jest.mock('./queueItf', () => ({
  buildQueueItf: (...args: unknown[]) => mockBuild(...args),
}));
jest.mock('./itfSyncExport', () => ({ exportItfSync: jest.fn() }));
const mockUpload = jest.fn();
jest.mock('./uploadItfSync', () => ({
  uploadItfSync: (...args: unknown[]) => mockUpload(...args),
}));

import type JSONAPISource from '@orbit/jsonapi';
import type Memory from '@orbit/memory';
import type { Task } from '@orbit/core';
import { isRemoteQueueHeld } from '../../utils/itfQueue';
import { markNeedItfSync, needItfSync } from '../../utils/needItfSync';
import { sendStartupQueueItf, startupItfSteps } from './startupItf';

const update = (id: string): Task => ({
  type: 'update',
  data: { id, operations: [] },
});

class FakeQueue {
  autoProcess = false;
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
  clear = jest.fn(async () => {
    this.tasks = [];
  });
  push = jest.fn((task: Task) => {
    this.tasks.push(task);
    return new Promise<void>(() => undefined);
  });
}

const setup = () => {
  const queue = new FakeQueue([update('t1'), update('t2')]);
  const remote = { requestQueue: queue } as unknown as JSONAPISource;
  const send = () =>
    sendStartupQueueItf({
      remote,
      memory: {} as Memory,
      token: 'token',
      errorReporter: {} as never,
    });
  const ids = () => queue.entries.map((t) => (t.data as { id: string }).id);
  return { queue, remote, send, ids };
};

const itf = {
  buffer: new Uint8Array([1]),
  fileName: 'apm_queue.itf',
  records: [],
  uploadPendingKeys: [],
  taskIds: ['t1'],
};

describe('sendStartupQueueItf (TT-7913)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    markNeedItfSync();
  });

  it('holds the queue while the ITF uploads, then clears only what it carried', async () => {
    const { send, ids, queue } = setup();
    let heldDuringUpload = false;
    mockBuild.mockResolvedValue(itf);
    mockUpload.mockImplementation(async () => {
      heldDuringUpload = isRemoteQueueHeld();
      // Not cleared before the server answers.
      expect(ids()).toEqual(['t1', 't2']);
      return '[{"type":"passage"}]';
    });

    expect(await send()).toBe('[{"type":"passage"}]');
    expect(heldDuringUpload).toBe(true);
    // t2 holds an operation the import can't apply: it replays per item.
    expect(ids()).toEqual(['t2']);
    expect(needItfSync()).toBe(false);
    expect(isRemoteQueueHeld()).toBe(false);
    expect(queue.autoProcess).toBe(true);
  });

  it('returns no report when the import lists no changes', async () => {
    const { send } = setup();
    mockBuild.mockResolvedValue(itf);
    mockUpload.mockResolvedValue('[]');
    expect(await send()).toBeUndefined();
  });

  it('keeps the whole queue and the flag when the import fails', async () => {
    const { send, ids } = setup();
    mockBuild.mockResolvedValue(itf);
    mockUpload.mockRejectedValue(new Error('Network Error'));

    expect(await send()).toBeUndefined();
    expect(ids()).toEqual(['t1', 't2']);
    expect(needItfSync()).toBe(true);
    expect(mockLogError).toHaveBeenCalled();
    expect(isRemoteQueueHeld()).toBe(false);
  });

  it('sends nothing and clears the flag when the queue has nothing to import', async () => {
    const { send, ids } = setup();
    mockBuild.mockResolvedValue(undefined);
    expect(await send()).toBeUndefined();
    expect(mockUpload).not.toHaveBeenCalled();
    expect(ids()).toEqual(['t1', 't2']);
    expect(needItfSync()).toBe(false);
  });
});

describe('startupItfSteps (TT-7913)', () => {
  it('sends the queue ITF for a lost connection, and no snapshot', () => {
    expect(startupItfSteps({ queued: 3, snapshotDue: false })).toEqual({
      queue: true,
      snapshot: false,
    });
  });

  it('sends the snapshot for offline mode, which queues nothing', () => {
    expect(startupItfSteps({ queued: 0, snapshotDue: true })).toEqual({
      queue: false,
      snapshot: true,
    });
  });

  it('sends both when the connection dropped and then offline mode followed', () => {
    expect(startupItfSteps({ queued: 2, snapshotDue: true })).toEqual({
      queue: true,
      snapshot: true,
    });
  });

  it('takes an old flag with an empty queue as offline mode', () => {
    expect(startupItfSteps({ queued: 0, snapshotDue: false })).toEqual({
      queue: false,
      snapshot: true,
    });
  });
});
