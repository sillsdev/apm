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
const mockSnapshot = jest.fn();
jest.mock('./itfSyncExport', () => ({
  exportItfSync: (...args: unknown[]) => mockSnapshot(...args),
}));
const mockBuild = jest.fn();
jest.mock('./queueItf', () => ({
  buildQueueItf: (...args: unknown[]) => mockBuild(...args),
}));

import type JSONAPISource from '@orbit/jsonapi';
import { markNeedItfSync, needItfSync } from '../../utils/needItfSync';
import {
  exportReconnectItf,
  type ExportReconnectItfArgs,
} from './reconnectItf';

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
