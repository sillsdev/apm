/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import type { MediaFileD } from '../model';
import { UPLOAD_COMPLETE } from '../store/upload/types';
import { OrbitNetworkErrorRetries } from '../../api-variable';

jest.mock('react-redux', () => ({
  shallowEqual: jest.fn(() => true),
  useDispatch: jest.fn(),
  useSelector: jest.fn(),
}));

const mockShowMessage = jest.fn();
jest.mock('../hoc/SnackBar', () => ({
  AlertSeverity: jest.requireActual('../hoc/useSnackBar').AlertSeverity,
  useSnackBar: () => ({ showMessage: mockShowMessage }),
}));

jest.mock('../store', () => ({
  uploadFiles: jest.fn((files: File[]) => ({
    type: 'UPLOAD_LIST',
    payload: files,
  })),
  nextUpload: jest.fn((props: unknown) => ({
    type: 'NEXT_UPLOAD',
    payload: props,
  })),
  uploadComplete: jest.fn(() => ({ type: 'UPLOAD_COMPLETE' })),
}));

jest.mock('../selector', () => ({
  mediaTabSelector: (state: {
    mediaTab: { uploadComplete: string; uploadFailed: string };
  }) => state.mediaTab,
  sharedSelector: (state: { shared: { mediaAttached: string } }) =>
    state.shared,
}));

jest.mock('../utils', () => ({
  infoMsg: jest.fn((err: Error, msg: string) => ({ err, msg })),
  logError: jest.fn(),
  Severity: { error: 'error', info: 'info' },
}));

jest.mock('../context/TokenProvider', () => ({
  TokenContext: React.createContext({ state: { accessToken: 'tok' } }),
}));

jest.mock('../utils/logErrorService', () => ({
  logError: jest.fn(),
  Severity: { info: 0, error: 1, retry: 2 },
}));

const mockCompressAudioFile = jest.fn(
  (file: File, _mimeType?: string, _onError?: (err: Error) => void) =>
    Promise.resolve(file)
);
jest.mock('../utils/compressAudioFile', () => ({
  compressAudioFile: (
    file: File,
    mimeType?: string,
    onError?: (err: Error) => void
  ) => mockCompressAudioFile(file, mimeType, onError),
}));

let mockMediaFiles: MediaFileD[] = [];
const mockMemory = {
  cache: {
    query: jest.fn(() => mockMediaFiles),
  },
  keyMap: {},
};

jest.mock('./index', () => {
  const pullTableList = jest.fn(() => Promise.resolve());
  const createMedia = jest.fn().mockResolvedValue({ id: 'created-id' });
  return {
    pullTableList,
    related: jest.requireActual('./related').related,
    /** Avoid real keyMap: pass through local ids for plan/passage/user/media */
    remoteIdNum: jest.fn(
      (_table: string, localId: string | undefined) => localId ?? ''
    ),
    useArtifactType: () => ({
      localizedArtifactTypeFromId: jest.fn(() => 'artifact-label'),
    }),
    useOfflnMediafileCreate: () => ({
      createMedia,
    }),
  };
});

let mockOffline = false;
const mockReporter = {};
const mockRemote = {};
const mockBackup = {};
const mockCoordinator = {
  getSource: jest.fn((name: string) => {
    if (name === 'remote') return mockRemote;
    if (name === 'backup') return mockBackup;
    return {};
  }),
};
const mockSetOrbitRetries = jest.fn();

jest.mock('../context/useGlobal', () => ({
  useGlobal: jest.fn((key: string) => {
    const map: Record<string, [unknown, jest.Mock]> = {
      errorReporter: [mockReporter, jest.fn()],
      memory: [mockMemory, jest.fn()],
      coordinator: [mockCoordinator, jest.fn()],
      user: ['user-1', jest.fn()],
      orbitRetries: [0, mockSetOrbitRetries],
    };
    return map[key] ?? [undefined, jest.fn()];
  }),
  useGetGlobal: jest.fn(() => (key: string) => {
    if (key === 'offline') return mockOffline;
    if (key === 'plan') return 'plan-1';
    return undefined;
  }),
}));

const mockState = {
  mediaTab: {
    uploadComplete: '{0} of {1} files uploaded successfully.',
    uploadFailed: 'Upload Failed!',
    pendingUploadQueuedHint: 'See {0}.',
    fileTooBig: '{0} is {1}MB, over the {2}MB limit.',
  },
  shared: {
    mediaAttached: 'Media attached',
  },
};

function makeFile(name = 'rec.webm') {
  return new File([new Uint8Array([1, 2, 3])], name, {
    type: 'audio/webm',
  });
}

function vernacularMedia(
  id: string,
  passageId: string,
  versionNumber: number
): MediaFileD {
  return {
    id,
    type: 'mediafile',
    attributes: { versionNumber } as MediaFileD['attributes'],
    relationships: {
      passage: { data: { id: passageId, type: 'passage' } },
      artifactType: { data: null },
    },
  } as MediaFileD;
}

describe('useMediaUpload', () => {
  let dispatch: jest.Mock;
  let useDispatch: jest.Mock;
  let useSelector: jest.Mock;
  let pullTableList: jest.Mock;
  let createMedia: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    mockOffline = false;
    mockMediaFiles = [];
    ({ useDispatch, useSelector } = require('react-redux'));
    dispatch = jest.fn((action: unknown) => action);
    useDispatch.mockReturnValue(dispatch);
    (useSelector as unknown as jest.Mock).mockImplementation(
      (sel: (s: typeof mockState) => unknown) => sel(mockState)
    );

    const idx = jest.requireMock('./index') as {
      pullTableList: jest.Mock;
      useOfflnMediafileCreate: () => { createMedia: jest.Mock };
    };
    pullTableList = idx.pullTableList;
    createMedia = idx.useOfflnMediafileCreate().createMedia;
    pullTableList.mockImplementation(() => Promise.resolve());
    createMedia.mockResolvedValue({ id: 'created-id' });
  });

  function renderUploadHook(props: {
    artifactId: string | null;
    passageId: string | undefined;
    localPlanId?: string;
    afterUploadCb: jest.Mock;
    beforeUpload?: () => Promise<void>;
    pendingRestore?: () => unknown;
    mimeType?: string;
  }) {
    const { renderHook } = require('@testing-library/react');
    const { useMediaUpload } = require('./useMediaUpload');
    return renderHook(() =>
      useMediaUpload({
        fields: {
          artifactId: props.artifactId,
          passageId: props.passageId,
          localPlanId: props.localPlanId,
        },
        pendingRestore: props.pendingRestore,
        afterUploadCb: props.afterUploadCb,
        beforeUpload: props.beforeUpload,
        mimeType: props.mimeType,
      })
    );
  }

  async function waitForNextUpload() {
    const { nextUpload } = require('../store');
    for (let i = 0; i < 50; i++) {
      if ((nextUpload as jest.Mock).mock.calls.length > 0) return nextUpload;
      await Promise.resolve();
    }
    expect(nextUpload).toHaveBeenCalled();
    return nextUpload;
  }

  async function completeUpload(
    upload: (files: File[]) => Promise<boolean>,
    files: File[],
    ...cbArgs: [number, boolean, unknown?]
  ) {
    const uploadPromise = upload(files);
    const nextUpload = await waitForNextUpload();
    const uploadProps = (nextUpload as jest.Mock).mock.calls.at(-1)![0];
    const cb = uploadProps.cb as (
      n: number,
      success: boolean,
      data?: unknown
    ) => void | Promise<void>;
    await cb(...cbArgs);
    return uploadPromise;
  }

  it('online success: pullTableList, dispatch UPLOAD_COMPLETE, snackbar, afterUploadCb', async () => {
    mockOffline = false;
    const afterUploadCb = jest.fn().mockResolvedValue(undefined);
    const { result } = renderUploadHook({
      artifactId: null,
      passageId: 'psg-1',
      afterUploadCb,
    });
    const upload = result.current as (files: File[]) => Promise<boolean>;

    const files = [makeFile()];

    await completeUpload(upload, files, 0, true, { stringId: 'media-1' });

    expect(pullTableList).toHaveBeenCalledWith(
      'mediafile',
      ['media-1'],
      mockMemory,
      mockRemote,
      mockBackup,
      mockReporter
    );

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: UPLOAD_COMPLETE })
    );
    expect(mockShowMessage).toHaveBeenCalledWith(
      '1 of 1 files uploaded successfully.'
    );
    expect(afterUploadCb).toHaveBeenCalledWith('media-1');
  });

  it('uploads each file as compressAudioFile returns it for the mimeType', async () => {
    const compressed = makeFile('rec.ogg');
    mockCompressAudioFile.mockResolvedValueOnce(compressed);
    const { result } = renderUploadHook({
      artifactId: null,
      passageId: 'psg-1',
      afterUploadCb: jest.fn().mockResolvedValue(undefined),
      mimeType: 'audio/ogg',
    });

    void result.current([makeFile()]);
    const nextUpload = await waitForNextUpload();

    expect(mockCompressAudioFile).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'rec.webm' }),
      'audio/ogg',
      expect.any(Function)
    );
    const uploadProps = (nextUpload as jest.Mock).mock.calls.at(-1)![0];
    expect(uploadProps.files[0]).toBe(compressed);
    expect(uploadProps.record.originalFile).toBe('rec.ogg');
  });

  it('logs a failed conversion at info level', async () => {
    const { logError } = jest.requireMock('../utils') as {
      logError: jest.Mock;
    };
    const convertError = new Error('convert failed');
    mockCompressAudioFile.mockImplementationOnce((file, _mimeType, onError) => {
      onError?.(convertError);
      return Promise.resolve(file);
    });
    const { result } = renderUploadHook({
      artifactId: null,
      passageId: 'psg-1',
      afterUploadCb: jest.fn().mockResolvedValue(undefined),
    });

    void result.current([makeFile()]);
    await waitForNextUpload();

    expect(logError).toHaveBeenCalledWith('info', mockReporter, convertError);
  });

  it('pulls the mediafile before afterUploadCb, and only once', async () => {
    // afterUploadCb consumers (e.g. ProvideRights) map the remote id to a local
    // id via the keyMap; that only works once the mediafile has been pulled.
    mockOffline = false;
    const order: string[] = [];
    pullTableList.mockImplementation(() => {
      order.push('pull');
      return Promise.resolve();
    });
    const afterUploadCb = jest.fn(() => {
      order.push('afterUploadCb');
      return Promise.resolve();
    });
    const { result } = renderUploadHook({
      artifactId: null,
      passageId: 'psg-1',
      afterUploadCb,
    });
    const upload = result.current as (files: File[]) => Promise<boolean>;

    await completeUpload(upload, [makeFile()], 0, true, {
      stringId: 'media-1',
    });

    expect(order).toEqual(['pull', 'afterUploadCb']);
    expect(pullTableList).toHaveBeenCalledTimes(1);
  });

  it('failure path: orbit retries, 0 of 1 snackbar, empty media id, no pullTableList', async () => {
    const afterUploadCb = jest.fn().mockResolvedValue(undefined);
    const { result } = renderUploadHook({
      artifactId: null,
      passageId: 'psg-1',
      afterUploadCb,
    });
    const upload = result.current as (files: File[]) => Promise<boolean>;

    await expect(
      completeUpload(upload, [makeFile()], 0, false, undefined)
    ).rejects.toThrow('Upload Failed!');

    expect(mockSetOrbitRetries).toHaveBeenCalledWith(
      OrbitNetworkErrorRetries - 1
    );
    expect(pullTableList).not.toHaveBeenCalled();
    expect(mockShowMessage).toHaveBeenCalledWith(
      '0 of 1 files uploaded successfully.'
    );
    expect(afterUploadCb).toHaveBeenCalledWith('');
  });

  it('silent success: no snackbar, afterUploadCb still runs', async () => {
    const afterUploadCb = jest.fn().mockResolvedValue(undefined);
    const { result } = renderUploadHook({
      artifactId: null,
      passageId: 'psg-1',
      afterUploadCb,
    });

    await completeUpload(
      (files) => result.current(files, true),
      [makeFile()],
      0,
      true,
      { stringId: 'media-1' }
    );

    expect(mockShowMessage).not.toHaveBeenCalled();
    expect(afterUploadCb).toHaveBeenCalledWith('media-1');
  });

  it('silent failure: no snackbar, still rejects', async () => {
    const afterUploadCb = jest.fn().mockResolvedValue(undefined);
    const { result } = renderUploadHook({
      artifactId: null,
      passageId: 'psg-1',
      afterUploadCb,
    });

    await expect(
      completeUpload(
        (files) => result.current(files, true),
        [makeFile()],
        0,
        false,
        undefined
      )
    ).rejects.toThrow('Upload Failed!');

    expect(mockShowMessage).not.toHaveBeenCalled();
    expect(afterUploadCb).toHaveBeenCalledWith('');
  });

  it.each([
    [false, 1],
    [true, 0],
  ])('terminal failure with silent=%p: %p warnings', async (silent, count) => {
    const { result } = renderUploadHook({
      artifactId: null,
      passageId: 'psg-1',
      afterUploadCb: jest.fn().mockResolvedValue(undefined),
    });

    void result.current([makeFile()], silent);
    const nextUpload = await waitForNextUpload();
    const { onTerminalFailure } = (nextUpload as jest.Mock).mock.calls.at(
      -1
    )![0];
    onTerminalFailure({ cloudRowDeleted: true });

    expect(mockShowMessage).toHaveBeenCalledTimes(count);
  });

  it('offline success: createMedia, snackbar, afterUploadCb with created id, no pullTableList', async () => {
    mockOffline = true;
    const afterUploadCb = jest.fn().mockResolvedValue(undefined);
    const { result } = renderUploadHook({
      artifactId: null,
      passageId: 'psg-1',
      afterUploadCb,
    });
    const upload = result.current as (files: File[]) => Promise<boolean>;

    await completeUpload(upload, [makeFile()], 0, true, { blob: true });

    expect(pullTableList).not.toHaveBeenCalled();
    expect(createMedia).toHaveBeenCalledWith({
      data: { blob: true },
      version: 1,
      size: expect.any(Number),
      passageId: 'psg-1',
      artifactTypeId: null,
      sourceMediaId: '',
      recordedbyUserId: 'user-1',
    });
    expect(mockShowMessage).toHaveBeenCalledWith(
      '1 of 1 files uploaded successfully.'
    );
    expect(afterUploadCb).toHaveBeenCalledWith('created-id');
  });

  it('getLatestVersion: existing vernacular versions yield num = 3 for offline createMedia', async () => {
    mockOffline = true;
    mockMediaFiles = [
      vernacularMedia('m1', 'psg-1', 1),
      vernacularMedia('m2', 'psg-1', 2),
      vernacularMedia('other', 'psg-9', 99),
    ];
    const afterUploadCb = jest.fn().mockResolvedValue(undefined);
    const { result } = renderUploadHook({
      artifactId: null,
      passageId: 'psg-1',
      afterUploadCb,
    });
    const upload = result.current as (files: File[]) => Promise<boolean>;

    await completeUpload(upload, [makeFile()], 0, true, { offline: true });

    expect(createMedia).toHaveBeenCalledWith({
      data: expect.any(Object),
      version: 3,
      size: expect.any(Number),
      passageId: 'psg-1',
      artifactTypeId: null,
      sourceMediaId: '',
      recordedbyUserId: 'user-1',
    });
  });

  it('getLatestVersion: no existing files yields num = 1', async () => {
    mockOffline = true;
    mockMediaFiles = [];
    const afterUploadCb = jest.fn().mockResolvedValue(undefined);
    const { result } = renderUploadHook({
      artifactId: null,
      passageId: 'psg-1',
      afterUploadCb,
    });
    const upload = result.current as (files: File[]) => Promise<boolean>;

    await completeUpload(upload, [makeFile()], 0, true, { offline: true });

    expect(createMedia).toHaveBeenCalledWith({
      data: expect.any(Object),
      version: 1,
      size: expect.any(Number),
      passageId: 'psg-1',
      artifactTypeId: null,
      sourceMediaId: '',
      recordedbyUserId: 'user-1',
    });
  });

  it('getLatestVersion: artifact Id skips version bump (num = 1)', async () => {
    mockOffline = true;
    mockMediaFiles = [vernacularMedia('m1', 'psg-1', 5)];
    const afterUploadCb = jest.fn().mockResolvedValue(undefined);
    const { result } = renderUploadHook({
      artifactId: 'art-1',
      passageId: 'psg-1',
      afterUploadCb,
    });
    const upload = result.current as (files: File[]) => Promise<boolean>;

    await completeUpload(upload, [makeFile()], 0, true, { offline: true });

    expect(createMedia).toHaveBeenCalledWith({
      data: expect.any(Object),
      version: 1,
      size: expect.any(Number),
      passageId: 'psg-1',
      artifactTypeId: 'art-1',
      sourceMediaId: '',
      recordedbyUserId: 'user-1',
    });
  });

  it('rejects when itemComplete bookkeeping throws', async () => {
    mockOffline = true;
    createMedia.mockRejectedValue(new Error('create failed'));
    const afterUploadCb = jest.fn().mockResolvedValue(undefined);
    const { result } = renderUploadHook({
      artifactId: null,
      passageId: 'psg-1',
      afterUploadCb,
    });
    const upload = result.current as (files: File[]) => Promise<boolean>;

    await expect(
      completeUpload(upload, [makeFile()], 0, true, { blob: true })
    ).rejects.toThrow('create failed');
    expect(afterUploadCb).not.toHaveBeenCalled();
  });

  it('empty file list resolves false without starting upload', async () => {
    const afterUploadCb = jest.fn().mockResolvedValue(undefined);
    const { result } = renderUploadHook({
      artifactId: null,
      passageId: 'psg-1',
      afterUploadCb,
    });
    const upload = result.current as (files: File[]) => Promise<boolean>;

    await expect(upload([])).resolves.toBe(false);
    expect(afterUploadCb).not.toHaveBeenCalled();
  });

  it('settles when afterUploadCb throws', async () => {
    const afterUploadCb = jest
      .fn()
      .mockRejectedValue(new Error('parent failed'));
    const { result } = renderUploadHook({
      artifactId: null,
      passageId: 'psg-1',
      afterUploadCb,
    });
    const upload = result.current as (files: File[]) => Promise<boolean>;

    await expect(
      completeUpload(upload, [makeFile()], 0, true, { stringId: 'media-1' })
    ).resolves.toBe(true);

    expect(afterUploadCb).toHaveBeenCalledWith('media-1');
  });

  it('dispatches uploadComplete action object, not the action creator function', async () => {
    const afterUploadCb = jest.fn().mockResolvedValue(undefined);
    const { result } = renderUploadHook({
      artifactId: null,
      passageId: 'psg-1',
      afterUploadCb,
    });
    const upload = result.current as (files: File[]) => Promise<boolean>;

    const { uploadComplete } = require('../store');
    await completeUpload(upload, [makeFile()], 0, true, {
      stringId: 'media-x',
    });

    const completeCalls = dispatch.mock.calls.filter(
      (c) => c[0]?.type === UPLOAD_COMPLETE
    );
    expect(completeCalls.length).toBeGreaterThanOrEqual(1);
    expect(completeCalls[0][0]).toEqual({ type: UPLOAD_COMPLETE });
    expect(uploadComplete).toHaveBeenCalled();
    expect(typeof completeCalls[0][0]).toBe('object');
  });

  it('uses latest performedBy/topic at upload time even if upload fn was captured earlier (TT-6646)', async () => {
    const afterUploadCb = jest.fn().mockResolvedValue(undefined);
    const { renderHook, act } = require('@testing-library/react');
    const { useMediaUpload } = require('./useMediaUpload');
    const { result, rerender } = renderHook(
      (props: { performedBy?: string; topic?: string }) =>
        useMediaUpload({
          fields: {
            artifactId: 'art-1',
            passageId: 'psg-1',
            performedBy: props.performedBy,
            topic: props.topic,
          },
          afterUploadCb,
        }),
      { initialProps: { performedBy: '', topic: '' } }
    );
    const staleUpload = result.current as (files: File[]) => Promise<boolean>;

    act(() => {
      rerender({ performedBy: 'Dharma', topic: 'Community Q1' });
    });

    const uploadPromise = staleUpload([makeFile()]);
    const nextUpload = await waitForNextUpload();
    const uploadProps = (nextUpload as jest.Mock).mock.calls.at(-1)![0];
    expect(uploadProps.record.performedBy).toBe('Dharma');
    expect(uploadProps.record.topic).toBe('Community Q1');

    const cb = uploadProps.cb as (
      n: number,
      success: boolean,
      data?: unknown
    ) => void | Promise<void>;
    await cb(0, true, { stringId: 'media-1' });
    await expect(uploadPromise).resolves.toBe(true);
  });

  /**
   * Recorded resource path (TT-7363 / Copilot r3918081583): SelectArtifactCategory
   * defers creating a newly typed category until commit()/beforeUpload. If
   * pendingRestore is snapshotted first, artifactCategoryId is omitted and Retry
   * restores the resource without its category — even though afterUploadCb would
   * later commit on success. Failure never reaches afterUploadCb's commit.
   */
  it('commits beforeUpload before capturing pendingRestore, even when upload fails', async () => {
    let catId: string | undefined;
    const beforeUpload = jest.fn(async () => {
      catId = 'new-cat-1';
    });
    const pendingRestore = jest.fn(() => ({
      kind: 'sectionresource' as const,
      sectionId: 'sec-1',
      description: 'Resource take',
      sequenceNum: 1,
      orgWorkflowStepId: 'ows-1',
      ...(catId ? { artifactCategoryId: catId } : {}),
    }));
    const afterUploadCb = jest.fn().mockResolvedValue(undefined);
    const { result } = renderUploadHook({
      artifactId: 'res-art',
      passageId: 'psg-1',
      afterUploadCb,
      beforeUpload,
      pendingRestore,
    });
    const upload = result.current as (files: File[]) => Promise<boolean>;

    const uploadPromise = upload([makeFile()]);
    const nextUpload = await waitForNextUpload();
    const uploadProps = (nextUpload as jest.Mock).mock.calls.at(-1)![0];
    expect(beforeUpload).toHaveBeenCalled();
    expect(pendingRestore).toHaveBeenCalled();
    expect(beforeUpload.mock.invocationCallOrder[0]).toBeLessThan(
      pendingRestore.mock.invocationCallOrder[0]
    );
    expect(uploadProps.pendingRestore).toEqual(
      expect.objectContaining({ artifactCategoryId: 'new-cat-1' })
    );

    const cb = uploadProps.cb as (
      n: number,
      success: boolean,
      data?: unknown
    ) => void | Promise<void>;
    await cb(0, false, undefined);
    await expect(uploadPromise).rejects.toThrow('Upload Failed!');
    expect(afterUploadCb).toHaveBeenCalledWith('');
  });

  it('logs and reports an importList upload failure', async () => {
    const { logError, infoMsg } = jest.requireMock('../utils') as {
      logError: jest.Mock;
      infoMsg: jest.Mock;
    };
    const { renderHook } = require('@testing-library/react');
    const { useMediaUpload } = require('./useMediaUpload');
    renderHook(() =>
      useMediaUpload({
        fields: { artifactId: null, passageId: undefined },
        importList: [makeFile('take.ogg')],
        beforeUpload: async () => {
          throw new Error('import failed');
        },
      })
    );

    for (let i = 0; i < 10; i++) await Promise.resolve();

    expect(mockShowMessage).toHaveBeenCalledWith('import failed', 'error');
    expect(infoMsg).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'import failed' }),
      'import upload failed'
    );
    expect(logError).toHaveBeenCalledWith(
      'error',
      mockReporter,
      infoMsg.mock.results.at(-1)?.value
    );
  });

  describe('upload errors', () => {
    type UploadCb = (
      n: number,
      success: boolean,
      data?: unknown,
      errorMessage?: string
    ) => void;

    /** The cb nextUpload was given for the file at index n. */
    async function uploadCbFor(n: number): Promise<UploadCb> {
      const { nextUpload } = require('../store');
      const calls = (nextUpload as jest.Mock).mock.calls;
      for (let i = 0; i < 50 && calls.length <= n; i++) await Promise.resolve();
      expect(calls.length).toBeGreaterThan(n);
      return calls[n][0].cb as UploadCb;
    }

    it('a single file that fails reports its own error instead of the summary', async () => {
      const { result } = renderUploadHook({
        artifactId: null,
        passageId: 'psg-1',
        afterUploadCb: jest.fn().mockResolvedValue(undefined),
      });
      const tooBig = 'rec.webm is 31.29MB, over the 20MB limit.';

      const uploadPromise = result.current([makeFile()]);
      (await uploadCbFor(0))(0, false, undefined, 'rec.webm:toobig:31.29');

      await expect(uploadPromise).rejects.toThrow(tooBig);
      expect(mockShowMessage).toHaveBeenCalledWith(tooBig, 'error');
      expect(mockShowMessage).not.toHaveBeenCalledWith(
        '0 of 1 files uploaded successfully.'
      );
    });

    it('several files that fail still show the summary and the general failure', async () => {
      const { result } = renderUploadHook({
        artifactId: null,
        passageId: 'psg-1',
        afterUploadCb: jest.fn().mockResolvedValue(undefined),
      });

      const uploadPromise = result.current([
        makeFile('a.webm'),
        makeFile('b.webm'),
      ]);
      (await uploadCbFor(0))(0, false, undefined, 'a.webm:toobig:31.29');
      (await uploadCbFor(1))(1, false, undefined, 'b.webm:toobig:32.50');

      await expect(uploadPromise).rejects.toThrow('Upload Failed!');
      expect(mockShowMessage).toHaveBeenLastCalledWith(
        '0 of 2 files uploaded successfully.'
      );
    });
  });
});
