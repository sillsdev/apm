/**
 * TT-7913: the web runner builds the catch-up ITF from the last data-changes
 * time (not the first load), and settles each take under the server id its
 * pulled row carries.
 */
jest.mock('../../api-variable', () => ({ isElectron: false }));
const mockExport = jest.fn();
jest.mock('../store/importexport/webItfSync', () => ({
  exportWebItfSync: (...args: unknown[]) => mockExport(...args),
}));
const mockSettle = jest.fn(async (..._args: unknown[]) => undefined);
const mockCount = jest.fn(async (..._args: unknown[]) => 0);
jest.mock('../store/upload/uploadPendingBlobs', () => ({
  settleUploadPendingFromItf: (...args: unknown[]) => mockSettle(...args),
  uploadPendingBlobCountForProjects: (...args: unknown[]) => mockCount(...args),
}));
jest.mock('../utils/logErrorService', () => ({
  __esModule: true,
  default: jest.fn(),
  Severity: { error: 1, info: 0 },
}));
jest.mock('../auth/bugsnagClient', () => ({ __esModule: true, default: {} }));

import type JSONAPISource from '@orbit/jsonapi';
import { LocalKey, localUserKey } from '../utils/localUserKey';
import {
  desktopCatchUpRunnerParts,
  lastDataChangesTime,
  serverMediafileId,
  webCatchUpRunnerParts,
} from './catchUpRunner';

const records: Record<string, unknown[]> = {
  project: [{ type: 'project', id: 'proj1' }],
  mediafile: [
    { type: 'mediafile', id: 'pulled', attributes: { offlineId: 'take-key' } },
  ],
};
const memory = {
  keyMap: {
    idToKey: (_t: string, _k: string, id: string) =>
      id === 'pulled' ? '77' : undefined,
  },
  cache: { getRecordsSync: (type: string) => records[type] ?? [] },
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

const queueRemote = {
  requestQueue: { reified: Promise.resolve(), length: 0, entries: [] },
} as unknown as JSONAPISource;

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
    expect(lastDataChangesTime()?.toUTC().toISO()).toBe(
      '2026-11-01T10:00:00.000Z'
    );
  });

  it('exports since the data-changes time read when the run started', async () => {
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
    await parts.exportItf();
    expect(mockExport.mock.calls[0][0].since.toUTC().toISO()).toBe(
      '2026-11-01T10:00:00.000Z'
    );
  });

  it('counts Upload Pending takes for the projects in memory', async () => {
    const parts = webCatchUpRunnerParts({ env, showReport: jest.fn() });
    await parts.checkDue(queueRemote);
    expect(mockCount).toHaveBeenCalledWith(new Set(['proj1']));
  });

  it('maps a take key to its pulled server id', () => {
    expect(serverMediafileId(memory as never, 'take-key')).toBe('77');
    expect(serverMediafileId(memory as never, 'unknown')).toBeUndefined();
  });

  it('shows the report only when it lists changes', async () => {
    const showReport = jest.fn();
    const parts = webCatchUpRunnerParts({ env, showReport });
    const file = { buffer: new Uint8Array(), fileName: 'f', records: [] };
    await parts.settleQueue(queueRemote, file, '[]');
    expect(showReport).not.toHaveBeenCalled();
    await parts.settleQueue(queueRemote, file, '[{"type":"passage"}]');
    expect(showReport).toHaveBeenCalledWith('[{"type":"passage"}]');
  });

  // TT-7913 desktop: same settle steps, pulled once; no takes, no report.
  it('settles the desktop queue after one pull', async () => {
    const pull = jest.fn(async () => undefined);
    const parts = desktopCatchUpRunnerParts({
      env: () => ({ ...env(), pull }),
    });
    const file = { buffer: new Uint8Array(), fileName: 'f', records: [] };
    await parts.settleQueue(queueRemote, file, '[{"type":"passage"}]');
    await parts.afterSent();
    expect(pull).toHaveBeenCalledTimes(1);
    expect(mockCount).not.toHaveBeenCalled();
  });
});
