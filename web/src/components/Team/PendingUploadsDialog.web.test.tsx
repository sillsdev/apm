/**
 * Web Pending Uploads dialog over Upload Pending blobs (TT-7904): a take the
 * server refused shows why, and Retry sends it again.
 */
import { act, cleanup, render, screen } from '@testing-library/react';
import { UploadType } from '../UploadType';
import type { UploadPendingEntry } from '../../store/upload/uploadPendingBlobs';

jest.mock('../../../api-variable', () => ({ isElectron: false }));
jest.mock('../../auth/bugsnagClient', () => ({}));
jest.mock('../../store', () => ({ nextUpload: jest.fn() }));
// Desktop's queue; its module graph needs API_CONFIG.
jest.mock('../../store/upload/pendingMediaUploads', () => ({
  dismissPendingMediaUpload: jest.fn(),
  loadPendingMediaUploads: () => [],
  subscribePendingMediaUploads: () => () => undefined,
}));

const mockList = jest.fn();
const mockInFlight = jest.fn((_key: string) => false);
jest.mock('../../store/upload/uploadPendingBlobs', () => ({
  listUploadPendingEntriesForProjects: () => mockList(),
  subscribeUploadPendingBlobs: () => () => undefined,
  discardUploadPendingBlob: jest.fn(),
  isUploadPendingInFlight: (key: string) => mockInFlight(key),
}));

const mockUploadOne = jest.fn();
jest.mock('../../crud/useUploadPendingBlobUpload', () => ({
  useUploadPendingBlobUpload: () => mockUploadOne,
}));

// Stable, as the real hook's useMemo is: a new set each render re-lists.
const mockProjectIds = new Set(['proj-1']);
jest.mock('./useUserProjectIds', () => ({
  useUserProjectIds: () => mockProjectIds,
}));
const mockCheckOnline = (cb: (connected: boolean) => void) => cb(true);
jest.mock('../../utils/useCheckOnline', () => ({
  useCheckOnline: () => mockCheckOnline,
}));
jest.mock('../../store/upload/completePendingUploadRetry', () => ({
  completePendingUploadRetry: jest.fn(),
}));
jest.mock('../../store/upload/flushKeptRowDeletes', () => ({
  flushKeptRowDeletes: jest.fn(async () => undefined),
}));
jest.mock('../../utils/logErrorService', () => ({
  logError: jest.fn(),
  Severity: { error: 1 },
}));

jest.mock('../../selector', () => ({
  mediaTabSelector: { name: 'mediaTabSelector' },
  sharedSelector: { name: 'sharedSelector' },
}));
const strings = {
  pendingUploadTitle: 'Pending Media Uploads',
  pendingUploadEmpty: 'No pending uploads',
  pendingUploadRetryOne: 'Retry',
  pendingUploadDismiss: 'Dismiss',
  pendingUploadBatchRetry: 'Retry All',
  pendingUploadOnDeviceOnly: 'Saved on this device only',
  pendingUploadRefused: 'Refused ({0})',
  pendingUploadRiskHint: 'Clearing site data can erase these.',
  close: 'Close',
};
jest.mock('react-redux', () => ({
  useSelector: () => strings,
  shallowEqual: jest.fn(),
  useDispatch: () => jest.fn(),
}));

const globals: Record<string, unknown> = {
  errorReporter: {},
  coordinator: undefined,
  connected: true,
  offline: false,
  user: 'user-1',
  saveResult: '',
};
jest.mock('../../context/useGlobal', () => ({
  useGlobal: (key: string) => [globals[key], jest.fn()],
  useGetGlobal: () => (key: string) => globals[key],
}));
jest.mock('../../context/TokenProvider', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    TokenContext: React.createContext({ state: { accessToken: 'token' } }),
  };
});
jest.mock('../../hoc/SnackBar', () => ({
  useSnackBar: () => ({ showMessage: jest.fn(), messageReset: jest.fn() }),
  AlertSeverity: { Warning: 'warning', Error: 'error', Info: 'info' },
}));

import { PendingUploadsDialog } from './PendingUploadsDialog';

const entry = (
  key: string,
  over: Partial<UploadPendingEntry['request']> = {}
): UploadPendingEntry => ({
  key,
  projectId: 'proj-1',
  file: new File(['a'], `${key}.webm`),
  retryCount: 0,
  request: {
    uploadType: UploadType.Media,
    record: {
      planId: 'plan-1',
      originalFile: `${key}.webm`,
      contentType: 'audio/webm',
    } as UploadPendingEntry['request']['record'],
    ...over,
  },
});

const flush = async () => {
  for (let i = 0; i < 10; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

const renderDialog = async () => {
  render(<PendingUploadsDialog open onClose={jest.fn()} />);
  await act(flush);
};

const clickRetryOn = async (index: number) => {
  await act(async () => {
    screen.getAllByText('Retry')[index]?.closest('button')?.click();
    await flush();
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  mockInFlight.mockReturnValue(false);
  mockUploadOne.mockResolvedValue('done');
});
afterEach(cleanup);

describe('PendingUploadsDialog on web (TT-7904)', () => {
  it('shows why the server refused a parked take', async () => {
    mockList.mockResolvedValue([
      entry('ok'),
      entry('refused', { parkedStatus: 403 }),
    ]);
    await renderDialog();

    expect(screen.getByText('Saved on this device only')).toBeTruthy();
    expect(screen.getByText('Refused (403)')).toBeTruthy();
  });

  it('Retry sends a parked take again', async () => {
    mockList.mockResolvedValue([entry('refused', { parkedStatus: 403 })]);
    await renderDialog();

    await clickRetryOn(0);

    expect(mockUploadOne).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'refused' }),
      expect.anything()
    );
  });

  it('Retry skips a take already uploading in this tab', async () => {
    mockList.mockResolvedValue([entry('busy')]);
    mockInFlight.mockImplementation((key) => key === 'busy');
    await renderDialog();

    await clickRetryOn(0);

    expect(mockUploadOne).not.toHaveBeenCalled();
  });

  describe('with Web Locks', () => {
    const grants: Array<() => Promise<unknown>> = [];
    const request = jest.fn(
      (_name: string, callback: (lock: Lock | null) => Promise<unknown>) =>
        new Promise((resolve) => {
          grants.push(() => callback({ name: _name } as Lock).then(resolve));
        })
    );
    beforeEach(() => {
      grants.length = 0;
      Object.defineProperty(navigator, 'locks', {
        configurable: true,
        value: { request },
      });
    });
    afterEach(() => {
      delete (navigator as unknown as { locks?: unknown }).locks;
    });

    it('Retry waits for a drain of the take’s project to end', async () => {
      mockList.mockResolvedValue([entry('a')]);
      await renderDialog();

      await clickRetryOn(0);
      expect(request).toHaveBeenCalledWith(
        'upload-pending-drain:proj-1',
        expect.any(Function)
      );
      expect(mockUploadOne).not.toHaveBeenCalled();

      // The drain holding the lock ends; the Retry gets it.
      await act(async () => {
        await grants[0]?.();
        await flush();
      });
      expect(mockUploadOne).toHaveBeenCalledWith(
        expect.objectContaining({ key: 'a' }),
        expect.anything()
      );
    });
  });
});
