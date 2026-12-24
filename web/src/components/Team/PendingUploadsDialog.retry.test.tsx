/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * TT-7363 (reopen, 2026-09-16): "After clicking Retry, the pending file is not
 * removed from the Pending Files dialog. As a result, the user can click Retry
 * multiple times for the same file."
 *
 * TT-7720: Retry while online goes through useCheckOnline (forceCheck) so orbit
 * status clears; batch-complete clears leftover saveResult / snack.
 * (Hook behavior is covered in useCheckOnline.test.ts.)
 *
 * Drives the **real** `nextUpload` thunk from the dialog's Retry button (axios
 * POST and the XHR PUT are stubbed to succeed) and asserts against the real
 * localStorage-backed `pendingMediaUploads` store, so the test sees the same
 * ordering production does: `nextUpload` awaits the success callback — which is
 * what re-reads the list into the dialog — *before* it drops the pending row.
 *
 * `actions.tsx` captures `window.api` into a module-level `ipc` const at import
 * time, so `window.api` must be set before the dialog (and, through it,
 * `actions`) is required — see jest-testing-takeaways.mdc "Module-level window /
 * global capture". RTL is required in the same cycle from
 * `@testing-library/react/pure` so hook and renderer share one React.
 */
import Axios from 'axios';
import { UploadType } from '../UploadType';
import { RESET_ORBIT_ERROR } from '../../store/orbit/types';

jest.mock('axios');
jest.mock('../../auth/bugsnagClient', () => ({}));

jest.mock('../../../api-variable', () => ({
  isElectron: true,
  API_CONFIG: { host: 'https://api.test', sizeLimit: '500' },
  OrbitNetworkErrorRetries: 5,
}));

jest.mock('../../utils/typeLimit', () => ({
  typeLimit: () => 500,
}));

const mockOrbitDispatches: unknown[] = [];
const mockCheckOnline = jest.fn();
jest.mock('../../utils/useCheckOnline', () => ({
  useCheckOnline: () => mockCheckOnline,
  Online: (_force: boolean, cb: (connected: boolean) => void) => cb(true),
}));

jest.mock('../../utils', () => ({
  // actions.tsx / writeFileLocal
  dataPath: jest.fn(
    async (_url: string, _type: unknown, local: { localname: string }) => {
      local.localname = 'C:/mock/media';
    }
  ),
  infoMsg: jest.fn((e: Error) => e.message),
  logError: jest.fn(),
  PathType: { MEDIA: 'media' },
  Severity: { error: 'error' },
  createPathFolder: jest.fn(async () => undefined),
  removeExtension: jest.requireActual('../../utils/removeExtension')
    .removeExtension,
}));

jest.mock('../../store/upload/uploadRetry', () => {
  const actual = jest.requireActual(
    '../../store/upload/uploadRetry'
  ) as typeof import('../../store/upload/uploadRetry');
  return {
    ...actual,
    waitForImportExportIdle: jest.fn(async () => undefined),
    sleepMs: jest.fn(() => Promise.resolve()),
  };
});

// The dialog reaches nextUpload through the store barrel; give it the real
// action creator without pulling the rest of the barrel's module graph.
jest.mock('../../store', () => require('../../store/upload/actions'));

// Secondary Orbit restore has its own coverage (restoreAfterPendingUpload.test
// / pendingUploadRetryGaps.test); here it only has to resolve.
const mockCompletePendingUploadRetry = jest.fn(async () => undefined);
jest.mock('../../store/upload/completePendingUploadRetry', () => ({
  completePendingUploadRetry: (...args: unknown[]) =>
    mockCompletePendingUploadRetry(...(args as [])),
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
  pendingUploadRetryLater: 'Retry later',
  pendingUploadPathLabel: 'File saved at: {0}',
  pendingUploadOnDeviceOnly: 'Saved on this device only',
  pendingUploadRiskHint: 'Clearing site data can erase these.',
  pendingUploadQueuedHint: 'Retry from Team → {0}.',
  pendingUploadMenu: 'Pending media uploads',
  pendingUploadLeaveLossWarn: 'This will permanently remove recordings.',
  close: 'Close',
  mustBeOnline: 'Must be online',
  cancel: 'Cancel',
  yes: 'Yes',
};

jest.mock('react-redux', () => ({
  useSelector: () => strings,
  shallowEqual: jest.fn(),
  // Thunk-aware dispatch so the real nextUpload action actually runs.
  useDispatch: () => {
    const dispatch = (action: unknown): unknown =>
      typeof action === 'function'
        ? (action as (d: unknown) => unknown)(dispatch)
        : action;
    return dispatch;
  },
}));

const globals: Record<string, unknown> = {
  errorReporter: {},
  coordinator: undefined,
  connected: true,
  offline: false,
  user: 'user-1',
  importexportBusy: false,
  saveResult: '',
};
jest.mock('../../context/useGlobal', () => ({
  useGlobal: (key: string) => [
    globals[key],
    jest.fn((v: unknown) => {
      globals[key] = v;
    }),
  ],
  useGetGlobal: () => (key: string) => globals[key],
}));

jest.mock('../../context/TokenProvider', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    TokenContext: React.createContext({
      state: { accessToken: 'token' },
    }),
  };
});

const mockShowMessage = jest.fn();
const mockMessageReset = jest.fn();
jest.mock('../../hoc/SnackBar', () => ({
  useSnackBar: () => ({
    showMessage: mockShowMessage,
    messageReset: mockMessageReset,
  }),
  AlertSeverity: { Warning: 'warning', Error: 'error', Info: 'info' },
}));

const mockedAxios = Axios as jest.Mocked<typeof Axios>;

const vndResponse = {
  data: {
    data: {
      id: '42',
      type: 'mediafiles',
      attributes: {
        'version-number': 1,
        'original-file': 'comment.mp3',
        'content-type': 'audio/mpeg',
        'audio-url': 'https://s3.example.com/comment.mp3',
      },
    },
  },
};

describe('PendingUploadsDialog Retry (TT-7363 / TT-7720)', () => {
  let writtenPaths: Set<string>;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    mockOrbitDispatches.length = 0;
    mockCheckOnline.mockImplementation(
      (cb: (connected: boolean) => void, _forceCheck?: boolean) => {
        // Mirror useCheckOnline errorReset when AmIOnline succeeds (TT-7720).
        mockOrbitDispatches.push({ type: RESET_ORBIT_ERROR });
        cb(true);
      }
    );
    localStorage.clear();

    writtenPaths = new Set<string>(['C:/mock/media/comment.mp3']);
    (window as unknown as { api: unknown }).api = {
      exists: jest.fn(async (p: string) => writtenPaths.has(p)),
      copyFile: jest.fn(async (_from: string, to: string) => {
        writtenPaths.add(to);
      }),
      write: jest.fn(async (p: string) => {
        writtenPaths.add(p);
      }),
      read: jest.fn(async () => new Uint8Array([1, 2, 3])),
    };

    const xhrProto = XMLHttpRequest.prototype;
    jest.spyOn(xhrProto, 'open').mockImplementation(() => undefined);
    jest.spyOn(xhrProto, 'send').mockImplementation(function (
      this: XMLHttpRequest
    ) {
      Object.defineProperty(this, 'status', { value: 200, configurable: true });
      if (this.onload) this.onload(new ProgressEvent('load'));
    });
    jest
      .spyOn(xhrProto, 'setRequestHeader')
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    delete (window as unknown as { api?: unknown }).api;
  });

  it('removes the row from the list after a successful retry', async () => {
    const pending =
      require('../../store/upload/pendingMediaUploads') as typeof import('../../store/upload/pendingMediaUploads');
    pending.appendPendingMediaUpload({
      localAbsolutePath: 'C:/mock/media/comment.mp3',
      fileSize: 3,
      uploadType: UploadType.Media,
      record: {
        planId: 'plan-1',
        versionNumber: 1,
        originalFile: 'comment.mp3',
        contentType: 'audio/mpeg',
        artifactTypeId: 'comment-type',
        passageId: 'passage-1',
        userId: 'user-1',
        recordedbyUserId: 'user-1',
        sourceSegments: '{}',
        performedBy: null,
        topic: '',
        eafUrl: '',
        transcription: '',
      } as never,
      restore: {
        kind: 'comment',
        discussionId: 'discussion-1',
        text: 'an audio comment',
      },
    });

    // Required after resetModules so nextUpload's axios instance is this one.
    const axiosForActions = require('axios').default ?? require('axios');
    (axiosForActions.post as jest.Mock).mockResolvedValue(vndResponse as never);
    mockedAxios.post.mockResolvedValue(vndResponse as never);

    const React = require('react') as typeof import('react');
    const { render, screen, cleanup, act } =
      require('@testing-library/react/pure') as typeof import('@testing-library/react/pure');
    const { PendingUploadsDialog } =
      require('./PendingUploadsDialog') as typeof import('./PendingUploadsDialog');

    render(
      React.createElement(PendingUploadsDialog, {
        open: true,
        onClose: jest.fn(),
      })
    );

    expect(screen.getByText('comment.mp3')).toBeTruthy();

    await act(async () => {
      screen.getByText('Retry').closest('button')?.click();
      for (let i = 0; i < 40; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    });

    // TT-7720: Retry force-checks online (clears orbit via useCheckOnline) and
    // batch-complete clears leftover saveResult / snack.
    expect(mockCheckOnline).toHaveBeenCalledWith(expect.any(Function), true);
    expect(mockOrbitDispatches).toContainEqual({ type: RESET_ORBIT_ERROR });
    expect(mockMessageReset).toHaveBeenCalled();
    expect(globals.saveResult).toBe('');

    // The store is the source of truth: the upload succeeded, so the row is gone.
    expect(pending.loadPendingMediaUploads()).toHaveLength(0);
    // ...and the dialog the user is looking at must agree, or Retry can be
    // clicked again and the same recording uploaded a second time.
    expect(screen.queryByText('comment.mp3')).toBeNull();
    expect(screen.getByText('No pending uploads')).toBeTruthy();

    cleanup();
  });

  // A passage added while disconnected has only its local id when the
  // recording is made; the server refuses that id (422).
  describe('a recording on a passage added offline (TT-7904)', () => {
    const passageRecords = [
      { type: 'passage', id: 'p-sent' },
      { type: 'passage', id: 'p-unsent' },
    ];
    const memory = {
      cache: {
        getRecordSync: ({ type, id }: { type: string; id: string }) =>
          passageRecords.find((r) => r.type === type && r.id === id),
      },
      keyMap: {
        idToKey: (_type: string, _key: string, id: string) =>
          id === 'p-sent' ? '321' : undefined,
      },
    };

    beforeEach(() => {
      globals.coordinator = {
        getSource: (name: string) => (name === 'memory' ? memory : {}),
      };
      writtenPaths.add('C:/mock/media/unsent.mp3');
      writtenPaths.add('C:/mock/media/sent.mp3');
    });

    afterEach(() => {
      (
        require('@testing-library/react/pure') as typeof import('@testing-library/react/pure')
      ).cleanup();
      globals.coordinator = undefined;
    });

    const addPending = (
      originalFile: string,
      passageId: string,
      localAbsolutePath = `C:/mock/media/${originalFile}`
    ) => {
      const pending =
        require('../../store/upload/pendingMediaUploads') as typeof import('../../store/upload/pendingMediaUploads');
      pending.appendPendingMediaUpload({
        localAbsolutePath,
        fileSize: 3,
        uploadType: UploadType.Media,
        record: {
          planId: '7',
          versionNumber: 1,
          originalFile,
          contentType: 'audio/mpeg',
          passageId,
          userId: '5',
          recordedbyUserId: '5',
        } as never,
      });
      return pending;
    };

    const clickAndSettle = async (label: string, nth = 0) => {
      const axiosForActions = require('axios').default ?? require('axios');
      const post = axiosForActions.post as jest.Mock;
      post.mockResolvedValue(vndResponse as never);
      const React = require('react') as typeof import('react');
      const { render, screen, act } =
        require('@testing-library/react/pure') as typeof import('@testing-library/react/pure');
      const { PendingUploadsDialog } =
        require('./PendingUploadsDialog') as typeof import('./PendingUploadsDialog');
      render(
        React.createElement(PendingUploadsDialog, {
          open: true,
          onClose: jest.fn(),
        })
      );
      await act(async () => {
        screen.getAllByText(label)[nth].closest('button')?.click();
        for (let i = 0; i < 60; i += 1) {
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      });
      return {
        screen,
        sentPassages: post.mock.calls.map(
          (c) => c[1]?.data?.relationships?.passage?.data?.id
        ),
      };
    };

    it('is sent with the passage id the server gave it', async () => {
      const pending = addPending('sent.mp3', 'p-sent');

      const { sentPassages } = await clickAndSettle('Retry');

      expect(sentPassages).toEqual(['321']);
      expect(pending.loadPendingMediaUploads()).toHaveLength(0);
    });

    // Saved before and after the passage reached the server: the same file
    // name, but each row names the passage by a different id.
    it('Retry leaves another take of the passage in the list', async () => {
      writtenPaths.add('C:/mock/media/later/sent.mp3');
      addPending('sent.mp3', 'p-sent');
      const pending = addPending(
        'sent.mp3',
        '321',
        'C:/mock/media/later/sent.mp3'
      );

      const { sentPassages } = await clickAndSettle('Retry', 0);

      expect(sentPassages).toEqual(['321']);
      expect(
        pending.loadPendingMediaUploads().map((p) => p.localAbsolutePath)
      ).toEqual(['C:/mock/media/later/sent.mp3']);
    });

    it('waits in the list while the passage is not on the server, and the next one goes', async () => {
      addPending('unsent.mp3', 'p-unsent');
      const pending = addPending('sent.mp3', 'p-sent');

      const { screen, sentPassages } = await clickAndSettle('Retry All');

      expect(sentPassages).toEqual(['321']);
      expect(
        pending.loadPendingMediaUploads().map((p) => p.record.originalFile)
      ).toEqual(['unsent.mp3']);
      expect(mockShowMessage).toHaveBeenCalledWith('Retry later', 'warning');
      // Not left busy: the user can try again.
      expect(
        (screen.getByText('Retry').closest('button') as HTMLButtonElement)
          .disabled
      ).toBe(false);
    });
  });

  it('Dismiss deletes the cloud row a failed PUT kept (TT-7907)', async () => {
    const pending =
      require('../../store/upload/pendingMediaUploads') as typeof import('../../store/upload/pendingMediaUploads');
    pending.appendPendingMediaUpload({
      localAbsolutePath: 'C:/mock/media/comment.mp3',
      fileSize: 3,
      uploadType: UploadType.Media,
      record: {
        planId: 'plan-1',
        originalFile: 'comment.mp3',
        contentType: 'audio/mpeg',
        passageId: 'passage-1',
        userId: 'user-1',
      } as never,
      keptMediafileId: '48464',
    });
    const axiosForActions = require('axios').default ?? require('axios');
    (axiosForActions.delete as jest.Mock).mockResolvedValue({});

    const React = require('react') as typeof import('react');
    const { render, screen, cleanup, act } =
      require('@testing-library/react/pure') as typeof import('@testing-library/react/pure');
    const { PendingUploadsDialog } =
      require('./PendingUploadsDialog') as typeof import('./PendingUploadsDialog');
    render(
      React.createElement(PendingUploadsDialog, {
        open: true,
        onClose: jest.fn(),
      })
    );

    await act(async () => {
      screen.getByText('Dismiss').closest('button')?.click();
      for (let i = 0; i < 10; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    });

    expect(pending.loadPendingMediaUploads()).toHaveLength(0);
    expect(
      (axiosForActions.delete as jest.Mock).mock.calls.map((c) => c[0])
    ).toEqual(['https://api.test/api/mediafiles/48464']);

    cleanup();
  });
});
