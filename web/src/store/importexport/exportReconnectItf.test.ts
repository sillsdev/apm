/**
 * TT-7913 (R1): the reconnect runner's one ITF export. An online session that
 * lost its connection (web, or desktop with queued edits) sends the ITF built
 * from its queue; desktop offline mode, which queues nothing, keeps the
 * snapshot export.
 */
const mockPlatform = { isElectron: false };
jest.mock('../../../api-variable', () => ({
  get isElectron() {
    return mockPlatform.isElectron;
  },
}));
jest.mock('../../utils/logErrorService', () => ({
  __esModule: true,
  default: jest.fn(),
  Severity: { error: 'error' },
}));
jest.mock('../../auth/bugsnagClient', () => ({
  __esModule: true,
  default: {},
}));
const mockBlobs = new Set(['take-1', 'take-2']);
jest.mock('../../utils/localMediaBlobStore', () => ({
  getLocalMediaBlob: async (key: string) =>
    mockBlobs.has(key) ? { key } : undefined,
}));
const mockSnapshot = jest.fn();
jest.mock('./itfSyncExport', () => ({
  exportItfSync: (...args: unknown[]) => mockSnapshot(...args),
}));
const mockBuild = jest.fn();
jest.mock('./buildQueueItf', () => ({
  buildQueueItf: (...args: unknown[]) => mockBuild(...args),
}));

import type JSONAPISource from '@orbit/jsonapi';
import {
  markNeedItfSync,
  markOfflineModeItf,
  needItfSync,
  needSnapshotItf,
} from '../../utils/needItfSync';
import { CATCH_UP_THRESHOLD } from '../../utils/catchUpThreshold';
import {
  desktopItfDue,
  exportReconnectItf,
  localTakeCount,
  type ExportReconnectItfArgs,
} from './exportReconnectItf';

const remoteWith = (length: number) =>
  ({
    requestQueue: { reified: Promise.resolve(), length },
  }) as unknown as JSONAPISource;
const argsFor = (remote: JSONAPISource) =>
  ({
    remote,
    memory: {},
    backup: undefined,
    getOfflineProject: jest.fn(),
    errorReporter: {},
    sourceDate: '2026-11-01T10:00:00.000Z',
  }) as unknown as ExportReconnectItfArgs;
const queueFile = {
  buffer: new Uint8Array([1]),
  fileName: 'apm_queue.itf',
  records: [],
  uploadPendingKeys: [],
  taskIds: ['t1'],
};
const snapshotFile = {
  buffer: new Uint8Array([2]),
  fileName: 's.itf',
  records: [],
};

describe('exportReconnectItf (TT-7913)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
  });

  it('builds the ITF from the queue on web, from the given source date', async () => {
    mockPlatform.isElectron = false;
    mockBuild.mockResolvedValue(queueFile);
    const remote = remoteWith(3);
    expect(await exportReconnectItf(argsFor(remote))).toBe(queueFile);
    expect(mockBuild).toHaveBeenCalledWith(
      expect.objectContaining({
        remote,
        sourceDate: '2026-11-01T10:00:00.000Z',
      })
    );
    expect(mockSnapshot).not.toHaveBeenCalled();
  });

  it('builds it from the queue on web even with nothing queued (local takes)', async () => {
    mockPlatform.isElectron = false;
    mockBuild.mockResolvedValue(queueFile);
    expect(await exportReconnectItf(argsFor(remoteWith(0)))).toBe(queueFile);
    expect(mockSnapshot).not.toHaveBeenCalled();
  });

  it('builds it from the queue on desktop when edits are queued (lost connection)', async () => {
    mockPlatform.isElectron = true;
    mockBuild.mockResolvedValue(queueFile);
    expect(await exportReconnectItf(argsFor(remoteWith(2)))).toBe(queueFile);
    expect(mockSnapshot).not.toHaveBeenCalled();
  });

  it('keeps the snapshot export on desktop when nothing is queued (offline mode)', async () => {
    mockPlatform.isElectron = true;
    mockSnapshot.mockResolvedValue(snapshotFile);
    expect(await exportReconnectItf(argsFor(remoteWith(0)))).toBe(snapshotFile);
    expect(mockBuild).not.toHaveBeenCalled();
  });

  it('clears the desktop flag when the queue holds nothing the import applies', async () => {
    mockPlatform.isElectron = true;
    markNeedItfSync();
    mockBuild.mockResolvedValue(undefined);
    expect(await exportReconnectItf(argsFor(remoteWith(1)))).toBeUndefined();
    expect(needItfSync()).toBe(false);
  });
});

describe('desktopItfDue (TT-7913, R2)', () => {
  const memory = { cache: { getRecordsSync: () => [] } } as never;
  beforeEach(() => localStorage.clear());

  it('replays a backlog below N per item, and drops the lost-connection flag', async () => {
    markNeedItfSync();
    expect(
      await desktopItfDue(remoteWith(CATCH_UP_THRESHOLD - 1), memory)
    ).toBe(false);
    expect(needItfSync()).toBe(false);
  });

  it('sends the queue ITF at N', async () => {
    markNeedItfSync();
    expect(await desktopItfDue(remoteWith(CATCH_UP_THRESHOLD), memory)).toBe(
      true
    );
    expect(needItfSync()).toBe(true);
  });

  it('always sends the snapshot when nothing is queued (offline mode)', async () => {
    expect(await desktopItfDue(remoteWith(0), memory)).toBe(true);
  });

  it('keeps a pending offline-mode snapshot due below N', async () => {
    markOfflineModeItf();
    await desktopItfDue(remoteWith(1), memory);
    expect(needSnapshotItf()).toBe(true);
  });
});

describe('localTakeCount (TT-7913)', () => {
  it('counts the local-only takes whose audio is on this device', async () => {
    const takes = [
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
      // Its audio is not here, so the ITF can't carry it.
      {
        type: 'mediafile',
        id: 'take-3',
        attributes: { audioUrl: 'local-media:take-3' },
      },
      // On the server already.
      {
        type: 'mediafile',
        id: 'm-1',
        attributes: { audioUrl: 'https://x/a.mp3' },
      },
    ];
    const memory = {
      keyMap: { idToKey: () => undefined },
      cache: {
        getRecordsSync: () => takes,
        getRecordSync: ({ id }: { id: string }) =>
          takes.find((t) => t.id === id),
      },
    } as never;
    expect(await localTakeCount(memory)).toBe(2);
  });
});
