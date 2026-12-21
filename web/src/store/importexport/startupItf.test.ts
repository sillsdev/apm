/** TT-7913: a desktop online start sends its queue ITF (N+ edits) and
 * snapshot ITF before the remote sends, as one run with one report. What
 * each carried clears only once the server confirms it. */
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
const mockBuild = jest.fn();
jest.mock('./buildQueueItf', () => ({
  buildQueueItf: (...args: unknown[]) => mockBuild(...args),
}));
const mockSnapshot = jest.fn();
jest.mock('./itfSyncExport', () => ({
  exportItfSync: (...args: unknown[]) => mockSnapshot(...args),
}));
const mockUpload = jest.fn();
jest.mock('./uploadItfSync', () => ({
  uploadItfSync: (...args: unknown[]) => mockUpload(...args),
}));

import type JSONAPISource from '@orbit/jsonapi';
import type Memory from '@orbit/memory';
import type { Task } from '@orbit/core';
import { CATCH_UP_THRESHOLD } from '../../utils/catchUpThreshold';
import { isRemoteQueueHeld } from '../../utils/remoteQueueHold';
import {
  cancelItfReconnect,
  dismissItfReconnect,
  getItfReconnectProgress,
  getItfReconnectStatus,
  subscribeItfReconnect,
  type ItfReconnectStatus,
} from '../../utils/itfReconnectRun';
import {
  markNeedItfSync,
  markOfflineModeItf,
  needItfSync,
  needSnapshotItf,
} from '../../utils/needItfSync';
import {
  listOfflineDeletes,
  recordOfflineDelete,
} from '../../utils/offlineDeletes';
import {
  sendStartupItfs,
  startupItfSteps,
  webStartupItfSteps,
} from './startupItf';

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

const deferred = <T>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

const queueFile = {
  buffer: new Uint8Array([1]),
  fileName: 'apm_queue.itf',
  records: [],
  uploadPendingKeys: [],
  taskIds: ['t1'],
};
const snapshotFile = {
  buffer: new Uint8Array([2]),
  fileName: 'snapshot.itf',
  records: [],
};
const queueReport = '[{"type":"organization","online":{}}]';
const snapshotReport = '[{"type":"passage","online":{}}]';

const setup = () => {
  const queue = new FakeQueue([update('t1'), update('t2')]);
  const remote = { requestQueue: queue } as unknown as JSONAPISource;
  const send = (steps: { queue: boolean; snapshot: boolean }) =>
    sendStartupItfs({
      remote,
      memory: {} as Memory,
      backup: undefined,
      getOfflineProject: jest.fn(),
      token: 'token',
      errorReporter: {} as never,
      steps,
    });
  const ids = () => queue.entries.map((t) => (t.data as { id: string }).id);
  return { queue, send, ids };
};

describe('startupItfSteps (TT-7913)', () => {
  const N = CATCH_UP_THRESHOLD;

  it('replays a lost connection below N per item, and sends no ITF', () => {
    expect(
      startupItfSteps({ queued: N - 2, takes: 1, snapshotDue: false })
    ).toEqual({ queue: false, snapshot: false });
  });

  it('sends the queue ITF at N (queued tasks plus local takes)', () => {
    expect(
      startupItfSteps({ queued: N - 1, takes: 1, snapshotDue: false })
    ).toEqual({ queue: true, snapshot: false });
  });

  it('always sends the snapshot for offline mode, which queues nothing', () => {
    expect(startupItfSteps({ queued: 0, takes: 0, snapshotDue: true })).toEqual(
      { queue: false, snapshot: true }
    );
  });

  it('sends both when the connection dropped and offline mode followed', () => {
    expect(startupItfSteps({ queued: N, takes: 0, snapshotDue: true })).toEqual(
      { queue: true, snapshot: true }
    );
    // TT-7904: below N too. The snapshot also carries the edits still
    // queued, so a per-item replay after it would send a create twice and an
    // older edit last (offline-sync-rules C1, C3).
    expect(startupItfSteps({ queued: 1, takes: 0, snapshotDue: true })).toEqual(
      { queue: true, snapshot: true }
    );
  });

  it('takes an old flag with an empty queue as offline mode', () => {
    expect(
      startupItfSteps({ queued: 0, takes: 0, snapshotDue: false })
    ).toEqual({ queue: false, snapshot: true });
  });
});

describe('webStartupItfSteps (TT-7904)', () => {
  const N = CATCH_UP_THRESHOLD;

  it('replays a backlog below N per item when the web app reopens', () => {
    expect(webStartupItfSteps({ queued: N - 2, takes: 1 })).toEqual({
      queue: false,
      snapshot: false,
    });
  });

  it('sends the catch-up ITF at N, local takes counting as well', () => {
    expect(webStartupItfSteps({ queued: N - 1, takes: 1 })).toEqual({
      queue: true,
      snapshot: false,
    });
    expect(webStartupItfSteps({ queued: 0, takes: N })).toEqual({
      queue: true,
      snapshot: false,
    });
  });

  it('never sends a snapshot: web has no offline-mode ITF', () => {
    expect(webStartupItfSteps({ queued: 0, takes: 0 })).toEqual({
      queue: false,
      snapshot: false,
    });
  });
});

describe('sendStartupItfs (TT-7913)', () => {
  let statuses: ItfReconnectStatus[];
  let progress: (number | undefined)[];
  let unsubscribe: () => void;

  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    statuses = [];
    progress = [];
    unsubscribe = subscribeItfReconnect(() => {
      statuses.push(getItfReconnectStatus());
      progress.push(getItfReconnectProgress());
    });
  });
  afterEach(() => {
    unsubscribe();
    dismissItfReconnect();
  });

  it('sends nothing for no steps', async () => {
    const { send } = setup();
    expect(await send({ queue: false, snapshot: false })).toEqual({
      sent: false,
    });
    expect(statuses).toEqual([]);
  });

  it('holds the queue while the queue ITF uploads, then clears only what it carried', async () => {
    markNeedItfSync();
    const { send, ids, queue } = setup();
    let heldDuringUpload = false;
    mockBuild.mockResolvedValue(queueFile);
    mockUpload.mockImplementation(async () => {
      heldDuringUpload = isRemoteQueueHeld();
      // Not cleared before the server answers.
      expect(ids()).toEqual(['t1', 't2']);
      return queueReport;
    });

    expect(await send({ queue: true, snapshot: false })).toEqual({
      sent: true,
      report: queueReport,
    });
    expect(heldDuringUpload).toBe(true);
    // t2 holds an operation the import can't apply: it replays per item.
    expect(ids()).toEqual(['t2']);
    expect(needItfSync()).toBe(false);
    expect(isRemoteQueueHeld()).toBe(false);
    expect(queue.autoProcess).toBe(true);
    expect(getItfReconnectStatus()).toBe('sent');
  });

  // TT-7904: web settles them once the pull brings the rows (Sources).
  it('names the Upload Pending takes a confirmed import carried', async () => {
    const { send } = setup();
    mockBuild.mockResolvedValue({ ...queueFile, uploadPendingKeys: ['k1'] });
    mockUpload.mockResolvedValue(queueReport);

    expect(await send({ queue: true, snapshot: false })).toEqual({
      sent: true,
      report: queueReport,
      uploadPendingKeys: ['k1'],
    });
  });

  it('names no takes when the import is not confirmed', async () => {
    const { send } = setup();
    mockBuild.mockResolvedValue({ ...queueFile, uploadPendingKeys: ['k1'] });
    mockUpload.mockRejectedValue(new Error('500'));

    expect(await send({ queue: true, snapshot: false })).toEqual({
      sent: false,
    });
  });

  it('runs both as one bar, queue in the first half, and ends in one report', async () => {
    markNeedItfSync();
    markOfflineModeItf();
    const { send, ids } = setup();
    mockBuild.mockResolvedValue(queueFile);
    mockSnapshot.mockResolvedValue(snapshotFile);
    mockUpload
      .mockImplementationOnce(async (args: { onApplying: () => void }) => {
        args.onApplying();
        return queueReport;
      })
      .mockImplementationOnce(async (args: { onApplying: () => void }) => {
        args.onApplying();
        return snapshotReport;
      });

    const result = await send({ queue: true, snapshot: true });

    expect(mockUpload.mock.calls.map(([a]) => a.file.fileName)).toEqual([
      'apm_queue.itf',
      'snapshot.itf',
    ]);
    expect(JSON.parse(result.report ?? '[]')).toEqual([
      { type: 'organization', online: {} },
      { type: 'passage', online: {} },
    ]);
    // Export, upload, apply of each, on one bar: the queue ITF below half.
    const shown = progress.filter(
      (p, i): p is number => p !== undefined && p !== progress[i - 1]
    );
    expect(shown).toEqual([0, 5, 30, 50, 55, 80]);
    expect(ids()).toEqual(['t2']);
    expect(needSnapshotItf()).toBe(false);
    expect(needItfSync()).toBe(false);
  });

  // TT-7904
  it('forgets the offline-mode deletes only once the snapshot import is confirmed', async () => {
    markOfflineModeItf();
    const del = { project: 'p1', type: 'passage', remoteId: '41' };
    recordOfflineDelete(del);
    const { send } = setup();
    mockSnapshot.mockResolvedValue({ ...snapshotFile, offlineDeletes: [del] });
    mockUpload.mockRejectedValueOnce(new Error('500'));

    await send({ queue: false, snapshot: true });
    expect(listOfflineDeletes()).toEqual([del]);

    dismissItfReconnect();
    mockUpload.mockResolvedValueOnce(snapshotReport);
    await send({ queue: false, snapshot: true });
    expect(listOfflineDeletes()).toEqual([]);
  });

  it('cancel of the queue ITF keeps the queue and the flags, and sends no snapshot', async () => {
    markNeedItfSync();
    markOfflineModeItf();
    const { send, ids } = setup();
    const upload = deferred<string>();
    mockBuild.mockResolvedValue(queueFile);
    mockUpload.mockImplementation(() => upload.promise);

    const run = send({ queue: true, snapshot: true });
    await new Promise((r) => setTimeout(r, 0));
    expect(getItfReconnectStatus()).toBe('uploading');
    cancelItfReconnect();
    const result = await run;

    expect(result).toEqual({ sent: false, report: undefined });
    expect(getItfReconnectStatus()).toBe('cancelled');
    expect(ids()).toEqual(['t1', 't2']);
    expect(needItfSync()).toBe(true);
    expect(needSnapshotItf()).toBe(true);
    expect(mockSnapshot).not.toHaveBeenCalled();
    expect(isRemoteQueueHeld()).toBe(false);
  });

  it('cancel of the snapshot keeps it due, after the queue ITF went', async () => {
    markNeedItfSync();
    markOfflineModeItf();
    const { send, ids } = setup();
    const snapshotUpload = deferred<string>();
    mockBuild.mockResolvedValue(queueFile);
    mockSnapshot.mockResolvedValue(snapshotFile);
    mockUpload
      .mockResolvedValueOnce(queueReport)
      .mockImplementationOnce(() => snapshotUpload.promise);

    const run = send({ queue: true, snapshot: true });
    await new Promise((r) => setTimeout(r, 0));
    cancelItfReconnect();
    const result = await run;

    expect(result).toEqual({ sent: true, report: queueReport });
    expect(getItfReconnectStatus()).toBe('cancelled');
    expect(ids()).toEqual(['t2']);
    expect(needSnapshotItf()).toBe(true);
  });

  it('keeps the whole queue and the flag when the queue import fails', async () => {
    markNeedItfSync();
    const { send, ids } = setup();
    mockBuild.mockResolvedValue(queueFile);
    mockUpload.mockRejectedValue(new Error('Network Error'));

    expect(await send({ queue: true, snapshot: false })).toEqual({
      sent: false,
      report: undefined,
    });
    expect(getItfReconnectStatus()).toBe('failed');
    expect(ids()).toEqual(['t1', 't2']);
    expect(needItfSync()).toBe(true);
    expect(mockLogError).toHaveBeenCalled();
    expect(isRemoteQueueHeld()).toBe(false);
  });

  it('sends no snapshot while queued edits no ITF could carry are left', async () => {
    // TT-7904: they replay per item first; the snapshot follows once the
    // queue is empty (Sources), else stays due.
    markOfflineModeItf();
    const { send, ids } = setup();
    mockBuild.mockResolvedValue(undefined);
    mockSnapshot.mockResolvedValue(snapshotFile);
    expect(await send({ queue: true, snapshot: true })).toEqual({
      sent: false,
      report: undefined,
      snapshotDeferred: true,
    });
    expect(mockSnapshot).not.toHaveBeenCalled();
    expect(mockUpload).not.toHaveBeenCalled();
    expect(ids()).toEqual(['t1', 't2']);
    expect(needSnapshotItf()).toBe(true);
  });

  it('sends nothing and clears the flag when the queue has nothing to import', async () => {
    markNeedItfSync();
    const { send, ids } = setup();
    mockBuild.mockResolvedValue(undefined);
    expect(await send({ queue: true, snapshot: false })).toEqual({
      sent: false,
      report: undefined,
    });
    expect(mockUpload).not.toHaveBeenCalled();
    expect(ids()).toEqual(['t1', 't2']);
    expect(needItfSync()).toBe(false);
    expect(getItfReconnectStatus()).toBe('idle');
  });
});
