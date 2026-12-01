/**
 * TT-7913: the reconnect runner's one ITF export. Until the queue-built ITF
 * (TT-7913 part 2) it is the snapshot export of each platform, which names no
 * queued tasks.
 */
const mockPlatform = { isElectron: false };
jest.mock('../../../api-variable', () => ({
  get isElectron() {
    return mockPlatform.isElectron;
  },
}));
const mockDesktop = jest.fn();
jest.mock('./itfSyncExport', () => ({
  exportItfSync: (...args: unknown[]) => mockDesktop(...args),
}));
const mockWeb = jest.fn();
jest.mock('./webItfSync', () => ({
  exportWebItfSync: (...args: unknown[]) => mockWeb(...args),
}));

import { DateTime } from 'luxon';
import {
  exportReconnectItf,
  type ExportReconnectItfArgs,
} from './reconnectItf';

const since = DateTime.fromISO('2026-11-01T10:00:00.000Z');
const args = {
  remote: undefined,
  memory: {},
  backup: undefined,
  getOfflineProject: jest.fn(),
  errorReporter: {},
  since,
} as unknown as ExportReconnectItfArgs;
const file = { buffer: new Uint8Array([1]), fileName: 'f.itf', records: [] };

describe('exportReconnectItf (TT-7913)', () => {
  beforeEach(() => jest.clearAllMocks());

  it('uses the web export, cut off at `since`, on web', async () => {
    mockPlatform.isElectron = false;
    mockWeb.mockResolvedValue(file);
    expect(await exportReconnectItf(args)).toBe(file);
    expect(mockWeb).toHaveBeenCalledWith(expect.objectContaining({ since }));
    expect(mockDesktop).not.toHaveBeenCalled();
  });

  it('uses the desktop export on desktop', async () => {
    mockPlatform.isElectron = true;
    mockDesktop.mockResolvedValue(undefined);
    expect(await exportReconnectItf(args)).toBeUndefined();
    expect(mockDesktop).toHaveBeenCalledTimes(1);
    expect(mockWeb).not.toHaveBeenCalled();
  });
});
