import JSONAPISource from '@orbit/jsonapi';
import {
  clearNeedItfSync,
  markItfImported,
  markNeedItfSync,
  markNeedItfSyncOnDisconnect,
  markOfflineModeItf,
  mayRunStartupItf,
  needItfSync,
  needSnapshotItf,
  shouldStartItfReconnect,
} from './needItfSync';
import { LocalKey } from './localUserKey';
import {
  isRemoteQueueHeld,
  releaseRemoteQueueOnReconnect,
} from './remoteQueueHold';

const mockLogError = jest.fn();
jest.mock('./logErrorService', () => ({
  __esModule: true,
  default: (...args: unknown[]) => mockLogError(...args),
  Severity: { error: 'error' },
}));
jest.mock('../auth/bugsnagClient', () => ({ __esModule: true, default: {} }));

describe('needItfSync', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('is off until an online-linked user goes offline', () => {
    expect(needItfSync()).toBe(false);
    markNeedItfSync();
    expect(needItfSync()).toBe(true);
    expect(localStorage.getItem(LocalKey.needItfSync)).toBe('true');
  });

  it('does not export ITF on a normal online Electron start', () => {
    expect(
      shouldStartItfReconnect({
        isElectron: true,
        offline: false,
        needItf: needItfSync(),
      })
    ).toBe(false);
  });

  it('exports ITF only after an offline session when back online on Electron', () => {
    markNeedItfSync();
    expect(
      shouldStartItfReconnect({
        isElectron: true,
        offline: false,
        needItf: true,
      })
    ).toBe(true);
    expect(
      shouldStartItfReconnect({
        isElectron: true,
        offline: true,
        needItf: true,
      })
    ).toBe(false);
    expect(
      shouldStartItfReconnect({
        isElectron: false,
        offline: false,
        needItf: true,
      })
    ).toBe(false);
  });

  // TT-7904: reopening the web app in town is the spec's main case. The
  // backlog decides (webStartupItfSteps), so every online web start asks.
  it('asks for the catch-up at every online web start, never offline', () => {
    const web = { isElectron: false, needItf: false };
    expect(mayRunStartupItf({ ...web, offline: false })).toBe(true);
    expect(mayRunStartupItf({ ...web, offline: true })).toBe(false);
    // Desktop still goes by its flag alone.
    expect(mayRunStartupItf({ ...web, isElectron: true, offline: false })).toBe(
      false
    );
    expect(
      mayRunStartupItf({ isElectron: true, offline: false, needItf: true })
    ).toBe(true);
  });

  // TT-7913: the web catch-up runner decides on the backlog itself.
  it('asks the web catch-up runner on every web reconnect, never in offline mode', () => {
    const web = { isElectron: false, needItf: false, webCatchUp: true };
    expect(shouldStartItfReconnect({ ...web, offline: false })).toBe(true);
    expect(shouldStartItfReconnect({ ...web, offline: true })).toBe(false);
    // Desktop still goes by its flag alone.
    expect(
      shouldStartItfReconnect({ ...web, isElectron: true, offline: false })
    ).toBe(false);
  });

  it('clears the flag when there is nothing to send or after a confirmed upload', () => {
    markNeedItfSync();
    clearNeedItfSync();
    expect(needItfSync()).toBe(false);
  });

  it('stays set after packaging so a failed or interrupted upload can retry', () => {
    markNeedItfSync();
    expect(needItfSync()).toBe(true);
    expect(
      shouldStartItfReconnect({
        isElectron: true,
        offline: false,
        needItf: true,
      })
    ).toBe(true);
  });
});

describe('markItfImported (TT-7913)', () => {
  beforeEach(() => localStorage.clear());

  const passageEdit = {
    type: 'update',
    data: {
      id: 't1',
      operations: [
        { op: 'replaceAttribute', record: { type: 'passage', id: 'p1' } },
      ],
    },
  };
  const teamRename = {
    type: 'update',
    data: {
      id: 't2',
      operations: [
        { op: 'updateRecord', record: { type: 'organization', id: 'o1' } },
      ],
    },
  };
  const makeRemote = (tasks: unknown[]) => {
    const queue = {
      autoProcess: true,
      reified: Promise.resolve(),
      entries: [...tasks],
      get length() {
        return queue.entries.length;
      },
      skip: jest.fn().mockResolvedValue(undefined),
      shift: jest.fn(async (): Promise<unknown> => queue.entries.shift()),
      push: jest.fn((task: unknown) => {
        queue.entries.push(task);
        return new Promise(() => undefined);
      }),
      unshift: jest.fn((task: unknown) => {
        queue.entries.unshift(task);
        return new Promise(() => undefined);
      }),
    };
    return { requestQueue: queue } as unknown as JSONAPISource & {
      requestQueue: typeof queue;
    };
  };

  it('a queue-built ITF removes the tasks it carried; the rest replay', async () => {
    markNeedItfSync();
    const remote = makeRemote([passageEdit, teamRename]);
    await markItfImported(remote, { taskIds: ['t1'] });
    expect(remote.requestQueue.entries).toEqual([teamRename]);
    // skip() drops only the first task; it is never the way to clear.
    expect(remote.requestQueue.skip).not.toHaveBeenCalled();
    expect(needItfSync()).toBe(false);
  });

  it('a queue-built ITF leaves a pending snapshot ITF due', async () => {
    markOfflineModeItf();
    const remote = makeRemote([passageEdit]);
    await markItfImported(remote, { taskIds: ['t1'] });
    expect(remote.requestQueue.entries).toEqual([]);
    expect(needSnapshotItf()).toBe(true);
    expect(needItfSync()).toBe(true);
  });

  it('a snapshot ITF clears the offline-mode flag and leaves the queue alone', async () => {
    markOfflineModeItf();
    const remote = makeRemote([passageEdit]);
    await markItfImported(remote, {});
    expect(remote.requestQueue.shift).not.toHaveBeenCalled();
    expect(remote.requestQueue.entries).toEqual([passageEdit]);
    expect(needSnapshotItf()).toBe(false);
    expect(needItfSync()).toBe(false);
  });

  it('reports a failed removal instead of throwing', async () => {
    const remote = makeRemote([passageEdit, teamRename]);
    remote.requestQueue.shift.mockRejectedValueOnce(new Error('settling'));
    await expect(
      markItfImported(remote, { taskIds: ['t1'] })
    ).resolves.toBeUndefined();
    expect(mockLogError).toHaveBeenCalled();
  });

  it('does nothing to a missing remote', async () => {
    await expect(
      markItfImported(undefined, { taskIds: ['t1'] })
    ).resolves.toBeUndefined();
  });
});

describe('needSnapshotItf (TT-7913)', () => {
  beforeEach(() => localStorage.clear());

  it('is set only by a manual switch to offline mode, and keeps an ITF due', () => {
    markNeedItfSync();
    expect(needSnapshotItf()).toBe(false);
    markOfflineModeItf();
    expect(needSnapshotItf()).toBe(true);
    clearNeedItfSync();
    // The lost-connection flag is gone, but the snapshot is still due.
    expect(needItfSync()).toBe(true);
  });
});

describe('markNeedItfSyncOnDisconnect (TT-7905)', () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => releaseRemoteQueueOnReconnect());
  const remote = (length: number) =>
    ({ requestQueue: { length } }) as unknown as JSONAPISource;

  it('marks ITF sync when Electron loses the network with queued edits', () => {
    markNeedItfSyncOnDisconnect({
      isElectron: true,
      offline: false,
      remote: remote(2),
    });
    expect(needItfSync()).toBe(true);
  });

  it('does not mark when the queue is empty', () => {
    markNeedItfSyncOnDisconnect({
      isElectron: true,
      offline: false,
      remote: remote(0),
    });
    expect(needItfSync()).toBe(false);
  });

  it('does not mark on web (it keeps no flag) or in offline-only mode', () => {
    markNeedItfSyncOnDisconnect({
      isElectron: false,
      offline: false,
      remote: remote(2),
    });
    markNeedItfSyncOnDisconnect({
      isElectron: true,
      offline: true,
      remote: remote(2),
    });
    expect(needItfSync()).toBe(false);
  });
});

/**
 * TT-7911: the queue is held from the moment the disconnect marks the ITF as
 * due, not only once the ITF starts. Otherwise a retry timer firing after the
 * network returns, but before the reconnect edge is seen, sends a queued edit
 * the ITF then sends again.
 */
describe('markNeedItfSyncOnDisconnect holds the queue (TT-7911)', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => releaseRemoteQueueOnReconnect());
  const remote = (length: number) =>
    ({
      requestQueue: { length, autoProcess: true },
    }) as unknown as JSONAPISource;

  it('holds the queue when the disconnect marks the ITF as needed', () => {
    const r = remote(2);
    markNeedItfSyncOnDisconnect({
      isElectron: true,
      offline: false,
      remote: r,
    });
    expect(isRemoteQueueHeld()).toBe(true);
    expect(r.requestQueue.autoProcess).toBe(false);
  });

  it('holds when an earlier offline session already left the ITF due', () => {
    markNeedItfSync();
    markNeedItfSyncOnDisconnect({
      isElectron: true,
      offline: false,
      remote: remote(0),
    });
    expect(isRemoteQueueHeld()).toBe(true);
  });

  it('does not hold when the queue is empty and no ITF is due', () => {
    markNeedItfSyncOnDisconnect({
      isElectron: true,
      offline: false,
      remote: remote(0),
    });
    expect(isRemoteQueueHeld()).toBe(false);
  });

  /**
   * TT-7904: web keeps no flag, but every web reconnect may take the
   * catch-up path, so queued edits wait for the reconnect edge too.
   */
  it('holds on web when edits are queued, until the reconnect edge', () => {
    const r = remote(2);
    markNeedItfSyncOnDisconnect({
      isElectron: false,
      offline: false,
      remote: r,
    });
    expect(isRemoteQueueHeld()).toBe(true);
    expect(r.requestQueue.autoProcess).toBe(false);
    expect(needItfSync()).toBe(false);

    releaseRemoteQueueOnReconnect();
    expect(isRemoteQueueHeld()).toBe(false);
    expect(r.requestQueue.autoProcess).toBe(true);
  });

  it('does not hold on web when nothing is queued', () => {
    markNeedItfSyncOnDisconnect({
      isElectron: false,
      offline: false,
      remote: remote(0),
    });
    expect(isRemoteQueueHeld()).toBe(false);
  });

  it('does not hold in offline-only mode', () => {
    markNeedItfSync();
    markNeedItfSyncOnDisconnect({
      isElectron: true,
      offline: true,
      remote: remote(2),
    });
    expect(isRemoteQueueHeld()).toBe(false);
  });
});
