/**
 * TT-7913: the web runner builds the queue ITF with the data-changes time
 * read when the run starts as its source date, counts the local-only takes it
 * carries towards N, and settles each take under the server id its pulled
 * row carries.
 */
jest.mock('../../api-variable', () => ({ isElectron: false }));
const mockExport = jest.fn();
/** Local-only takes with their audio here (localTakeCount, exportReconnectItf). */
const mockTakes = jest.fn(async (..._args: unknown[]) => 2);
jest.mock('../store/importexport/exportReconnectItf', () => ({
  exportReconnectItf: (...args: unknown[]) => mockExport(...args),
  localTakeCount: (...args: unknown[]) => mockTakes(...args),
}));
const mockSettle = jest.fn(async (..._args: unknown[]) => undefined);
let mockIdle: Promise<void> = Promise.resolve();
jest.mock('../store/upload/uploadPendingBlobs', () => ({
  settleUploadPendingFromItf: (...args: unknown[]) => mockSettle(...args),
  whenUploadPendingIdle: () => mockIdle,
}));
/** Blobs on this device, by key. */
const mockBlobs = new Set(['take-1', 'take-2']);
jest.mock('../utils/localMediaBlobStore', () => ({
  getLocalMediaBlob: async (key: string) =>
    mockBlobs.has(key) ? { key } : undefined,
}));
jest.mock('../utils/logErrorService', () => ({
  __esModule: true,
  default: jest.fn(),
  Severity: { error: 1, info: 0 },
}));
jest.mock('../auth/bugsnagClient', () => ({ __esModule: true, default: {} }));

import type JSONAPISource from '@orbit/jsonapi';
import { LocalKey, localUserKey } from '../utils/localUserKey';
import { CATCH_UP_THRESHOLD } from '../utils/catchUpThreshold';
import {
  lastDataChangesTime,
  serverMediafileId,
  webCatchUpRunnerParts,
} from './webCatchUpRunner';

const records: Record<string, unknown[]> = {
  project: [{ type: 'project', id: 'proj1' }],
  mediafile: [
    { type: 'mediafile', id: 'pulled', attributes: { offlineId: 'take-key' } },
    // Local-only takes; take-3's audio is not on this device.
    {
      type: 'mediafile',
      id: 'take-1',
      attributes: { audioUrl: 'local-media:take-1' },
    },
    {
      type: 'mediafile',
      id: 'take-2',
      attributes: { audioUrl: 'local-media:take-2' },
    },
    {
      type: 'mediafile',
      id: 'take-3',
      attributes: { audioUrl: 'local-media:take-3' },
    },
  ],
};
const byId = (type: string, id: string) =>
  (records[type] ?? []).find((r) => (r as { id: string }).id === id);
const memory = {
  keyMap: {
    idToKey: (_t: string, _k: string, id: string) =>
      id === 'pulled' ? '77' : undefined,
  },
  cache: {
    getRecordsSync: (type: string) => records[type] ?? [],
    getRecordSync: ({ type, id }: { type: string; id: string }) =>
      byId(type, id),
  },
};
const env = () =>
  ({
    memory,
    backup: undefined,
    getOfflineProject: jest.fn(),
    pull: jest.fn(async () => undefined),
  }) as unknown as ReturnType<
    Parameters<typeof webCatchUpRunnerParts>[0]['env']
  >;

const remoteWith = (length: number) =>
  ({
    requestQueue: { reified: Promise.resolve(), length, entries: [] },
  }) as unknown as JSONAPISource;
const queueRemote = remoteWith(0);

describe('web catch-up runner (TT-7913)', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(LocalKey.userId, 'u1');
    jest.clearAllMocks();
  });

  it('reads the last data-changes time, or nothing when unset or invalid', () => {
    expect(lastDataChangesTime()).toBeUndefined();
    localStorage.setItem(localUserKey(LocalKey.time), 'not a date');
    expect(lastDataChangesTime()).toBeUndefined();
    localStorage.setItem(
      localUserKey(LocalKey.time),
      '2026-11-01T10:00:00.000Z'
    );
    expect(lastDataChangesTime()).toBe('2026-11-01T10:00:00.000Z');
  });

  it('builds the ITF from the data-changes time read when the run started', async () => {
    localStorage.setItem(
      localUserKey(LocalKey.time),
      '2026-11-01T10:00:00.000Z'
    );
    const parts = webCatchUpRunnerParts({ env, showReport: jest.fn() });
    await parts.checkDue(queueRemote);
    // A pull during the run moves the time on; the ITF must not follow it.
    localStorage.setItem(
      localUserKey(LocalKey.time),
      '2026-11-30T10:00:00.000Z'
    );
    await parts.exportItf(queueRemote);
    const [args] = mockExport.mock.calls[0];
    expect(args.sourceDate).toBe('2026-11-01T10:00:00.000Z');
    // The queue-built ITF reads the remote's queue.
    expect(args.remote).toBe(queueRemote);
  });

  it('is due when queued edits plus those takes reach N', async () => {
    const parts = webCatchUpRunnerParts({ env, showReport: jest.fn() });
    expect(await parts.checkDue(remoteWith(CATCH_UP_THRESHOLD - 3))).toBe(
      false
    );
    expect(await parts.checkDue(remoteWith(CATCH_UP_THRESHOLD - 2))).toBe(true);
  });

  it('builds the ITF only once the take the drain is sending is done', async () => {
    let idle!: () => void;
    mockIdle = new Promise((resolve) => {
      idle = resolve;
    });
    const parts = webCatchUpRunnerParts({ env, showReport: jest.fn() });
    const exported = parts.exportItf(queueRemote);
    await Promise.resolve();
    expect(mockExport).not.toHaveBeenCalled();
    idle();
    await exported;
    expect(mockExport).toHaveBeenCalledTimes(1);
    mockIdle = Promise.resolve();
  });

  it('maps a take key to its pulled server id', () => {
    expect(serverMediafileId(memory as never, 'take-key')).toBe('77');
    expect(serverMediafileId(memory as never, 'unknown')).toBeUndefined();
  });

  it('shows the report only when it lists changes', async () => {
    const showReport = jest.fn();
    const parts = webCatchUpRunnerParts({ env, showReport });
    const file = { buffer: new Uint8Array(), fileName: 'f', records: [] };
    await parts.settleImport(file, '[]');
    expect(showReport).not.toHaveBeenCalled();
    await parts.settleImport(file, '[{"type":"passage"}]');
    expect(showReport).toHaveBeenCalledWith('[{"type":"passage"}]');
  });
});
