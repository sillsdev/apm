/**
 * TT-7913: web catch-up takes the ITF for a backlog of N or more, and after a
 * confirmed import pulls data changes, then marks the ITF's Upload Pending
 * takes Cloud-backed, then shows the change report.
 */
const mockLogError = jest.fn();
jest.mock('./logErrorService', () => ({
  __esModule: true,
  default: (...args: unknown[]) => mockLogError(...args),
  logError: (...args: unknown[]) => mockLogError(...args),
  Severity: { error: 'error', info: 'info' },
}));
jest.mock('../auth/bugsnagClient', () => ({ __esModule: true, default: {} }));

import type JSONAPISource from '@orbit/jsonapi';
import { CATCH_UP_THRESHOLD } from './catchUpThreshold';
import { createWebCatchUp } from './webCatchUp';

const remoteWith = (length: number) =>
  ({
    requestQueue: { reified: Promise.resolve(), length },
  }) as unknown as JSONAPISource;

const setup = (overrides = {}) => {
  const steps: string[] = [];
  const deps = {
    countUploadPending: jest.fn(async () => 0),
    pull: jest.fn(async () => {
      steps.push('pull');
    }),
    settleUploadPending: jest.fn(async (keys: string[]) => {
      steps.push(`settle:${keys.join(',')}`);
    }),
    showReport: jest.fn((report: string | undefined) => {
      steps.push(`report:${report}`);
    }),
    ...overrides,
  };
  return { steps, deps, catchUp: createWebCatchUp(deps) };
};

describe('web catch-up (TT-7913)', () => {
  beforeEach(() => mockLogError.mockClear());

  describe('checkDue (Q7)', () => {
    it('counts queued edits plus Upload Pending takes against N', async () => {
      const below = setup({
        countUploadPending: jest.fn(async () => CATCH_UP_THRESHOLD - 4),
      });
      const at = setup({
        countUploadPending: jest.fn(async () => CATCH_UP_THRESHOLD - 3),
      });
      expect(await below.catchUp.checkDue(remoteWith(3))).toBe(false);
      expect(await at.catchUp.checkDue(remoteWith(3))).toBe(true);
    });

    it('is not due without a remote', async () => {
      const { catchUp } = setup({
        countUploadPending: jest.fn(async () => CATCH_UP_THRESHOLD),
      });
      expect(await catchUp.checkDue(undefined)).toBe(false);
    });
  });

  describe('settleImport (after a confirmed import)', () => {
    it('pulls, then marks the takes Cloud-backed, then shows the report', async () => {
      const { steps, catchUp } = setup();
      await catchUp.settleImport({ uploadPendingKeys: ['take-key'] }, '[]');
      expect(steps).toEqual(['pull', 'settle:take-key', 'report:[]']);
    });

    it('settles nothing when the ITF carried no takes', async () => {
      const { steps, catchUp } = setup();
      await catchUp.settleImport({}, undefined);
      expect(steps).toEqual(['pull', 'settle:', 'report:undefined']);
    });

    it('still settles and reports when the pull fails', async () => {
      const { steps, catchUp } = setup({
        pull: jest.fn(async () => {
          throw new Error('offline again');
        }),
      });
      await catchUp.settleImport({ uploadPendingKeys: ['k1'] }, undefined);
      expect(steps).toEqual(['settle:k1', 'report:undefined']);
      expect(mockLogError).toHaveBeenCalled();
    });
  });
});
