jest.mock('./uploadPendingBlobs', () => ({
  isUploadPendingInFlight: (key: string) => key === 'busy',
}));

import { UploadType } from '../../components/UploadType';
import type { UploadPendingEntry } from './uploadPendingBlobs';
import {
  drainUploadPending,
  waitForProjectDrainLock,
  withProjectDrainLock,
} from './drainUploadPending';

const entry = (key: string): UploadPendingEntry => ({
  key,
  projectId: 'proj1',
  file: new File(['a'], `${key}.webm`),
  retryCount: 0,
  request: {
    uploadType: UploadType.Media,
    record: {} as UploadPendingEntry['request']['record'],
  },
});

describe('drainUploadPending', () => {
  const keysOf = (upload: jest.Mock) =>
    upload.mock.calls.map(([e]: [UploadPendingEntry]) => e.key);

  it('does nothing for an empty queue', async () => {
    const upload = jest.fn();
    await expect(drainUploadPending([], upload)).resolves.toEqual({
      stopped: false,
      notReady: new Set(),
    });
    expect(upload).not.toHaveBeenCalled();
  });

  it('uploads each entry in order, one at a time', async () => {
    const order: string[] = [];
    let running = 0;
    const upload = jest.fn(async (e: UploadPendingEntry) => {
      running += 1;
      expect(running).toBe(1);
      order.push(e.key);
      await Promise.resolve();
      running -= 1;
      return 'done' as const;
    });

    await drainUploadPending([entry('a'), entry('b'), entry('c')], upload);
    expect(order).toEqual(['a', 'b', 'c']);
  });

  it('stops at a transient failure so the next online event resumes', async () => {
    const upload = jest.fn(async (e: UploadPendingEntry) =>
      e.key === 'b' ? ('transient' as const) : ('done' as const)
    );

    const pass = await drainUploadPending(
      [entry('a'), entry('b'), entry('c')],
      upload
    );
    expect(keysOf(upload)).toEqual(['a', 'b']);
    expect(pass.stopped).toBe(true);
  });

  it('goes on past a take that is not ready, and reports it (TT-7904)', async () => {
    const upload = jest.fn(async (e: UploadPendingEntry) =>
      e.key === 'a' ? ('notReady' as const) : ('done' as const)
    );

    const pass = await drainUploadPending([entry('a'), entry('b')], upload);
    expect(keysOf(upload)).toEqual(['a', 'b']);
    expect(pass).toEqual({ stopped: false, notReady: new Set(['a']) });
  });

  it('goes on past a take the server refused for good (TT-7904)', async () => {
    const upload = jest.fn(async (e: UploadPendingEntry) =>
      e.key === 'a' ? ('permanent' as const) : ('done' as const)
    );

    const pass = await drainUploadPending([entry('a'), entry('b')], upload);
    expect(keysOf(upload)).toEqual(['a', 'b']);
    expect(pass).toEqual({ stopped: false, notReady: new Set() });
  });

  it('stops before the next take while held', async () => {
    let isHeld = false;
    const upload = jest.fn(async () => {
      isHeld = true;
      return 'done' as const;
    });

    const pass = await drainUploadPending(
      [entry('a'), entry('b')],
      upload,
      () => isHeld
    );
    expect(keysOf(upload)).toEqual(['a']);
    expect(pass.stopped).toBe(true);
  });

  it('skips an entry already uploading in this tab', async () => {
    const upload = jest.fn(async (_e: UploadPendingEntry) => 'done' as const);

    await drainUploadPending([entry('busy'), entry('a')], upload);
    expect(keysOf(upload)).toEqual(['a']);
  });
});

describe('withProjectDrainLock', () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(
    globalThis,
    'navigator'
  );
  afterEach(() => {
    if (originalNavigator) {
      Object.defineProperty(globalThis, 'navigator', originalNavigator);
    }
  });

  /** Web Locks where `held` names are taken by another tab. */
  const setLocks = (held: string[]) => {
    const request = jest.fn(
      async (
        name: string,
        _options: LockOptions,
        callback: (lock: Lock | null) => Promise<unknown>
      ) => callback(held.includes(name) ? null : ({ name } as Lock))
    );
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { locks: { request } },
    });
    return request;
  };

  it('drains while holding the project lock, only if it is free', async () => {
    const request = setLocks([]);
    const drain = jest.fn(async () => 'drained');

    await expect(withProjectDrainLock('p1', drain, 'skipped')).resolves.toBe(
      'drained'
    );
    expect(request).toHaveBeenCalledWith(
      'upload-pending-drain:p1',
      { ifAvailable: true },
      expect.any(Function)
    );
  });

  it('skips when another tab is draining the same project', async () => {
    setLocks(['upload-pending-drain:p1']);
    const drain = jest.fn(async () => 'drained');

    await expect(withProjectDrainLock('p1', drain, 'skipped')).resolves.toBe(
      'skipped'
    );
    expect(drain).not.toHaveBeenCalled();
  });

  it('still drains a different project', async () => {
    setLocks(['upload-pending-drain:p1']);
    await expect(
      withProjectDrainLock('p2', async () => 'drained', 'skipped')
    ).resolves.toBe('drained');
  });

  it('drains unlocked without Web Locks', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {},
    });
    await expect(
      withProjectDrainLock('p1', async () => 'drained', 'skipped')
    ).resolves.toBe('drained');
  });
});

describe('waitForProjectDrainLock (TT-7904)', () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(
    globalThis,
    'navigator'
  );
  afterEach(() => {
    if (originalNavigator) {
      Object.defineProperty(globalThis, 'navigator', originalNavigator);
    }
  });

  /** One lock per name, granted in turn, as Web Locks does. */
  const setQueuedLocks = () => {
    const tails = new Map<string, Promise<unknown>>();
    const request = jest.fn(
      (name: string, callback: (lock: Lock | null) => Promise<unknown>) => {
        const run = (tails.get(name) ?? Promise.resolve()).then(() =>
          callback({ name } as Lock)
        );
        tails.set(
          name,
          run.catch(() => undefined)
        );
        return run;
      }
    );
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { locks: { request } },
    });
    return request;
  };

  it('waits for a drain holding the lock, then runs', async () => {
    const request = setQueuedLocks();
    let endBackground!: () => void;
    const background = navigator.locks.request(
      'upload-pending-drain:p1',
      () =>
        new Promise<void>((resolve) => {
          endBackground = resolve;
        })
    );
    const retry = jest.fn(async () => 'done');

    const result = waitForProjectDrainLock('p1', retry);
    await Promise.resolve();
    await Promise.resolve();
    expect(retry).not.toHaveBeenCalled();

    endBackground();
    await background;
    await expect(result).resolves.toBe('done');
    // Asked without ifAvailable, so it queues instead of giving up.
    expect(request).toHaveBeenLastCalledWith(
      'upload-pending-drain:p1',
      expect.any(Function)
    );
  });

  it('runs unlocked without Web Locks', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {},
    });
    await expect(
      waitForProjectDrainLock('p1', async () => 'done')
    ).resolves.toBe('done');
  });
});
