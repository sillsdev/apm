/**
 * TT-7720: Network error status must be cleared when AmIOnline succeeds,
 * including when `connected` is already true (stale ORBIT_RETRY after offline
 * save → reconnect → Pending Retry without a connected false→true edge).
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { act, renderHook } from '@testing-library/react';
import Axios from 'axios';
import { RESET_ORBIT_ERROR } from '../store/orbit/types';

jest.mock('axios');

jest.mock('../../api-variable', () => ({
  API_CONFIG: { host: 'https://api.test', snagId: '' },
  OrbitNetworkErrorRetries: 5,
  isElectron: true,
}));

jest.mock('@bugsnag/js', () => ({
  resumeSession: jest.fn(),
  pauseSession: jest.fn(),
}));

const mockOrbitReset = jest.fn(async () => undefined);
jest.mock('../crud/orbitReset', () => ({
  orbitReset: (...args: unknown[]) => mockOrbitReset(...(args as [])),
}));

const mockStartItfOnReconnect = jest.fn((_args: { offline: boolean }) => false);
jest.mock('./itfReconnectRun', () => ({
  startItfOnReconnect: (args: { offline: boolean }) =>
    mockStartItfOnReconnect(args),
}));

jest.mock('../store', () => ({
  resetOrbitError: () => ({ type: 'RESET_ORBIT_ERROR' }),
}));

jest.mock('../utils', () => {
  const { LocalKey } =
    jest.requireActual<typeof import('./localUserKey')>('./localUserKey');
  return { LocalKey };
});

const mockDispatch = jest.fn();
jest.mock('react-redux', () => ({
  useDispatch: () => mockDispatch,
}));

const globals: Record<string, unknown> = {
  connected: true,
  offline: false,
  orbitRetries: 5,
  coordinator: {
    getSource: () => ({ requestQueue: { empty: true } }),
  },
};
const setConnected = jest.fn((v: boolean) => {
  globals.connected = v;
});
const setOrbitRetries = jest.fn((v: number) => {
  globals.orbitRetries = v;
});

jest.mock('../context/useGlobal', () => ({
  useGlobal: (key: string) => {
    if (key === 'connected') return [globals.connected, setConnected];
    if (key === 'orbitRetries') return [globals.orbitRetries, setOrbitRetries];
    if (key === 'coordinator') return [globals.coordinator, jest.fn()];
    return [globals[key], jest.fn()];
  },
  useGetGlobal: () => (key: string) => globals[key],
}));

import {
  isRemoteQueueHeld,
  releaseRemoteQueueOnReconnect,
} from './remoteQueueHold';

const mockedAxios = Axios as jest.Mocked<typeof Axios>;

describe('useCheckOnline (TT-7720)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    globals.connected = true;
    globals.offline = false;
    globals.orbitRetries = 5;
    mockedAxios.get.mockResolvedValue({ data: {} } as never);
    mockStartItfOnReconnect.mockReturnValue(false);
  });

  it('clears orbit error status when already connected without queue.retry', async () => {
    globals.orbitRetries = 2;
    const { useCheckOnline } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('./useCheckOnline') as typeof import('./useCheckOnline');

    const { result } = renderHook(() => useCheckOnline('TT-7720'));

    await act(async () => {
      await new Promise<void>((resolve) => {
        result.current(() => resolve(), true);
      });
    });

    expect(mockedAxios.get).toHaveBeenCalledWith(
      'https://api.test/api/AmIOnline/',
      expect.objectContaining({ timeout: 10000 })
    );
    expect(mockDispatch).toHaveBeenCalledWith({ type: RESET_ORBIT_ERROR });
    expect(setOrbitRetries).toHaveBeenCalledWith(5);
    // Must not retry the Orbit queue while already online — that re-fires
    // non-network failures (TT-7720 follow-up: passagestatechanges 403 → 500).
    expect(mockOrbitReset).not.toHaveBeenCalled();
  });

  it('corrects a stale localStorage connected flag when already connected', async () => {
    localStorage.setItem('connected', 'false');
    const { useCheckOnline } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('./useCheckOnline') as typeof import('./useCheckOnline');

    const { result } = renderHook(() => useCheckOnline('stale-flag'));

    await act(async () => {
      await new Promise<void>((resolve) => {
        result.current(() => resolve(), true);
      });
    });

    expect(localStorage.getItem('connected')).toBe('true');
  });

  it('runs full orbitReset and sets connected when coming back online', async () => {
    globals.connected = false;
    const { useCheckOnline } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('./useCheckOnline') as typeof import('./useCheckOnline');

    const { result } = renderHook(() => useCheckOnline('TT-7720'));

    await act(async () => {
      await new Promise<void>((resolve) => {
        result.current(() => resolve(), true);
      });
    });

    // Cleared before and after queue.retry (retry can re-set ORBIT_RETRY).
    expect(mockDispatch).toHaveBeenCalledWith({ type: RESET_ORBIT_ERROR });
    expect(
      mockDispatch.mock.calls.filter(
        (c) => (c[0] as { type?: string })?.type === RESET_ORBIT_ERROR
      ).length
    ).toBeGreaterThanOrEqual(2);
    expect(mockOrbitReset).toHaveBeenCalled();
    expect(setConnected).toHaveBeenCalledWith(true);
  });

  it('marks ITF sync when the network drops with queued edits (TT-7905)', async () => {
    const savedCoordinator = globals.coordinator;
    globals.coordinator = {
      getSource: () => ({ requestQueue: { empty: false, length: 2 } }),
    };
    mockedAxios.get.mockRejectedValue({ response: undefined } as never);
    const { useCheckOnline } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('./useCheckOnline') as typeof import('./useCheckOnline');

    const { result } = renderHook(() => useCheckOnline('TT-7905'));

    await act(async () => {
      await new Promise<void>((resolve) => {
        result.current(() => resolve(), true);
      });
    });

    expect(setConnected).toHaveBeenCalledWith(false);
    expect(localStorage.getItem('needItfSync')).toBe('true');
    // TT-7911: held until the reconnect edge so no retry races the ITF.
    expect(isRemoteQueueHeld()).toBe(true);
    releaseRemoteQueueOnReconnect();
    globals.coordinator = savedCoordinator;
  });

  describe('edits queued after the drop was noticed (TT-7904)', () => {
    const savedCoordinator = globals.coordinator;
    const queue = { empty: true, length: 0, autoProcess: true };
    const { useCheckOnline } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('./useCheckOnline') as typeof import('./useCheckOnline');

    const check = async () => {
      const { result } = renderHook(() => useCheckOnline('TT-7904'));
      await act(async () => {
        await new Promise<void>((resolve) => {
          result.current(() => resolve());
        });
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    };
    const networkDown = () =>
      mockedAxios.get.mockRejectedValue({ response: undefined } as never);
    const networkUp = () =>
      mockedAxios.get.mockResolvedValue({ data: {} } as never);
    const queueEdits = (length: number) =>
      Object.assign(queue, { length, empty: length === 0 });

    beforeEach(() => {
      Object.assign(queue, { empty: true, length: 0, autoProcess: true });
      globals.coordinator = { getSource: () => ({ requestQueue: queue }) };
    });
    afterEach(() => {
      releaseRemoteQueueOnReconnect();
      globals.coordinator = savedCoordinator;
    });

    // A sheet Save checks the connection before its own edit is queued.
    it('marks the ITF and holds the queue at the next check', async () => {
      networkDown();
      await check();
      expect(globals.connected).toBe(false);
      expect(localStorage.getItem('needItfSync')).toBeNull();

      queueEdits(1);
      await check();

      expect(localStorage.getItem('needItfSync')).toBe('true');
      expect(isRemoteQueueHeld()).toBe(true);
      expect(queue.autoProcess).toBe(false);
    });

    it('marks nothing while no edit is queued', async () => {
      networkDown();
      await check();
      await check();

      expect(localStorage.getItem('needItfSync')).toBeNull();
      expect(isRemoteQueueHeld()).toBe(false);
    });

    // An offline answer can arrive while the reconnect is still replaying:
    // it takes the hold again, then the app goes connected.
    it('an online answer ends a hold left after the reconnect', async () => {
      networkDown();
      await check();
      queueEdits(1);
      await check();
      globals.connected = true;

      networkUp();
      mockStartItfOnReconnect.mockImplementation(() => {
        releaseRemoteQueueOnReconnect();
        return false;
      });
      await check();

      expect(mockStartItfOnReconnect).toHaveBeenCalledTimes(1);
      expect(mockOrbitReset).toHaveBeenCalledTimes(1);
      expect(isRemoteQueueHeld()).toBe(false);
    });
  });

  it('sends an ITF instead of replaying the queue when one is due (TT-7911)', async () => {
    globals.connected = false;
    mockStartItfOnReconnect.mockReturnValue(true);
    const { useCheckOnline } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('./useCheckOnline') as typeof import('./useCheckOnline');

    const { result } = renderHook(() => useCheckOnline('TT-7911'));

    await act(async () => {
      await new Promise<void>((resolve) => {
        result.current(() => resolve(), true);
      });
    });

    expect(mockStartItfOnReconnect).toHaveBeenCalledWith({ offline: false });
    expect(mockOrbitReset).not.toHaveBeenCalled();
    expect(mockDispatch).toHaveBeenCalledWith({ type: RESET_ORBIT_ERROR });
    expect(setConnected).toHaveBeenCalledWith(true);
  });

  it('only asks for an ITF on the reconnect edge (TT-7911)', async () => {
    const { useCheckOnline } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('./useCheckOnline') as typeof import('./useCheckOnline');

    const { result } = renderHook(() => useCheckOnline('TT-7911'));

    await act(async () => {
      await new Promise<void>((resolve) => {
        result.current(() => resolve(), true);
      });
    });

    expect(mockStartItfOnReconnect).not.toHaveBeenCalled();
  });
});

describe('Online (TT-7904)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedAxios.get.mockResolvedValue({ data: {} } as never);
  });

  const { Online } =
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('./useCheckOnline') as typeof import('./useCheckOnline');

  it('answers false once, without asking the server, when not checking', async () => {
    const cb = jest.fn();
    Online(false, cb);
    // let a request, had one been made, resolve
    await act(async () => {
      await Promise.resolve();
    });
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith(false);
    expect(mockedAxios.get).not.toHaveBeenCalled();
  });

  it('answers once with the server result when checking', async () => {
    const cb = jest.fn();
    await act(async () => {
      await new Promise<void>((resolve) => {
        Online(true, (r) => {
          cb(r);
          resolve();
        });
      });
    });
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith(true);
  });
});

describe('useCheckOnline in offline mode (TT-7904)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    globals.connected = false;
    globals.offline = true;
    mockedAxios.get.mockResolvedValue({ data: {} } as never);
  });

  afterAll(() => {
    globals.offline = false;
    globals.connected = true;
  });

  it('calls back once with false and does not reconnect', async () => {
    const { useCheckOnline } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('./useCheckOnline') as typeof import('./useCheckOnline');
    const { result } = renderHook(() => useCheckOnline('TT-7904'));
    const cb = jest.fn();
    await act(async () => {
      result.current(cb);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith(false);
    expect(mockStartItfOnReconnect).not.toHaveBeenCalled();
    expect(setConnected).not.toHaveBeenCalledWith(true);
  });
});
