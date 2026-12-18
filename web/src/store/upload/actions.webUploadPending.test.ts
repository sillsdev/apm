/* eslint-disable @typescript-eslint/no-require-imports */
import Axios from 'axios';
import { UploadType } from '../../components/UploadType';
import { type MediaFileAttributes } from '../../model';
import { nextUpload } from './actions';
import { logError as logErrorImpl } from '../../utils';

// Web: the Upload Pending queue is the Local Media Blob store (ADR 0016).
jest.mock('../../../api-variable', () => ({
  API_CONFIG: { host: 'https://api.test', sizeLimit: '500' },
  isElectron: false,
}));
jest.mock('../../utils/typeLimit', () => ({
  typeLimit: () => 500,
}));
jest.mock('axios');
jest.mock('../../auth/bugsnagClient', () => ({}));

const appendPendingMediaUpload = jest.fn();
const updatePendingMediaUpload = jest.fn();
const removePendingMediaUpload = jest.fn();
const removeMatchingPendingUploads = jest.fn();
const findPendingUploadIdForIdentity = jest.fn();
jest.mock('./pendingMediaUploads', () => ({
  appendPendingMediaUpload: (...a: unknown[]) => appendPendingMediaUpload(...a),
  updatePendingMediaUpload: (...a: unknown[]) => updatePendingMediaUpload(...a),
  removePendingMediaUpload: (...a: unknown[]) => removePendingMediaUpload(...a),
  removeMatchingPendingUploads: (...a: unknown[]) =>
    removeMatchingPendingUploads(...a),
  findPendingUploadIdForIdentity: (...a: unknown[]) =>
    findPendingUploadIdForIdentity(...a),
  pendingUploadOfflineFields: () => ({}),
  markPendingUploadAudioSent: jest.fn(),
}));

const events: string[] = [];
const saveUploadPendingBlob = jest.fn();
const findUploadPendingKeyForIdentity = jest.fn();
const recordUploadPendingFailure = jest.fn();
const settleUploadPending = jest.fn();
const markUploadPendingAudioSent = jest.fn();
const uploadPendingAudioSentTo = jest.fn();
const claimUploadPending = jest.fn();
const joinUploadPending = jest.fn();
const releaseUploadPending = jest.fn();
jest.mock('./uploadPendingBlobs', () => ({
  saveUploadPendingBlob: (...a: unknown[]) => saveUploadPendingBlob(...a),
  findUploadPendingKeyForIdentity: (...a: unknown[]) =>
    findUploadPendingKeyForIdentity(...a),
  recordUploadPendingFailure: (...a: unknown[]) =>
    recordUploadPendingFailure(...a),
  settleUploadPending: (...a: unknown[]) => settleUploadPending(...a),
  markUploadPendingAudioSent: (...a: unknown[]) =>
    markUploadPendingAudioSent(...a),
  uploadPendingAudioSentTo: (...a: unknown[]) => uploadPendingAudioSentTo(...a),
  claimUploadPending: (...a: unknown[]) => claimUploadPending(...a),
  joinUploadPending: (...a: unknown[]) => joinUploadPending(...a),
  releaseUploadPending: (...a: unknown[]) => releaseUploadPending(...a),
  newUploadPendingKey: () => 'new-key',
}));

jest.mock('./uploadPendingBackgroundSync', () => ({
  requestUploadPendingBackgroundSync: jest.fn(async () => undefined),
}));

jest.mock('../../utils', () => ({
  dataPath: jest.fn(),
  infoMsg: jest.fn((e: Error) => e.message),
  logError: jest.fn(),
  PathType: { MEDIA: 'media' },
  Severity: { error: 'error' },
  createPathFolder: jest.fn(),
  removeExtension: jest.fn((name: string) => ({ name, ext: 'mp3' })),
}));

jest.mock('./uploadRetry', () => {
  const actual = jest.requireActual(
    './uploadRetry'
  ) as typeof import('./uploadRetry');
  return {
    ...actual,
    waitForImportExportIdle: jest.fn(async () => undefined),
    sleepMs: jest.fn(() => Promise.resolve()),
  };
});

const logError = logErrorImpl as jest.Mock;

const mockedAxios = Axios as jest.Mocked<typeof Axios>;

const record = {
  planId: '1',
  versionNumber: 1,
  originalFile: 'test.mp3',
  contentType: 'audio/mpeg',
  artifactTypeId: '',
  passageId: 'passage-1',
  userId: '1',
  recordedbyUserId: '1',
  sourceMediaId: '',
  sourceSegments: '{}',
  performedBy: null,
  topic: '',
  eafUrl: '',
  transcription: '',
} as MediaFileAttributes & {
  planId: string;
  artifactTypeId: string;
  passageId: string;
  userId: string;
  recordedbyUserId: string;
  sourceMediaId: string;
};

const vndResponse = {
  data: {
    data: {
      id: 42,
      type: 'mediafiles',
      attributes: {
        'original-file': 'test.mp3',
        'content-type': 'audio/mpeg',
        'audio-url': 'https://s3.example.com/test.mp3',
      },
    },
  },
};

const makeFile = () =>
  new File([new Uint8Array([1, 2, 3])], 'test.mp3', { type: 'audio/mpeg' });

const settle = async () => {
  for (let i = 0; i < 10; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

const run = (extra: Partial<Parameters<typeof nextUpload>[0]> = {}) => {
  const cb = jest.fn();
  nextUpload({
    record,
    files: [makeFile()],
    n: 0,
    token: 'token',
    offline: false,
    errorReporter: {} as never,
    uploadType: UploadType.Media,
    projectId: 'project-1',
    cb,
    ...extra,
  })(jest.fn());
  return cb;
};

let putStatus = 200;

beforeEach(() => {
  jest.clearAllMocks();
  events.length = 0;
  putStatus = 200;
  findUploadPendingKeyForIdentity.mockResolvedValue(undefined);
  uploadPendingAudioSentTo.mockResolvedValue(undefined);
  claimUploadPending.mockReturnValue(true);
  saveUploadPendingBlob.mockImplementation(async () => {
    events.push('save');
  });
  settleUploadPending.mockResolvedValue(undefined);
  recordUploadPendingFailure.mockResolvedValue(undefined);
  mockedAxios.post.mockImplementation(async () => {
    events.push('post');
    return vndResponse as never;
  });

  const xhrProto = XMLHttpRequest.prototype;
  jest.spyOn(xhrProto, 'open').mockImplementation(() => undefined);
  jest.spyOn(xhrProto, 'send').mockImplementation(function (
    this: XMLHttpRequest
  ) {
    Object.defineProperty(this, 'status', {
      value: putStatus,
      configurable: true,
    });
    if (this.onload) this.onload(new ProgressEvent('load'));
  });
  jest.spyOn(xhrProto, 'setRequestHeader').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('nextUpload on web saves an Upload Pending Local Media Blob', () => {
  it('saves the recording on the device before the cloud attempt', async () => {
    run();
    await settle();

    expect(events).toEqual(['save', 'post']);
    expect(saveUploadPendingBlob).toHaveBeenCalledWith(
      expect.objectContaining({
        key: 'new-key',
        projectId: 'project-1',
        request: expect.objectContaining({
          uploadType: UploadType.Media,
          record: expect.objectContaining({ originalFile: 'test.mp3' }),
        }),
      })
    );
  });

  it('marks it Cloud-backed under the mediafile id after success', async () => {
    const cb = run();
    await settle();

    expect(cb).toHaveBeenCalledWith(0, true, expect.anything());
    expect(settleUploadPending).toHaveBeenCalledWith({
      key: 'new-key',
      mediafileId: '42',
      projectId: 'project-1',
      identity: {
        planId: '1',
        passageId: 'passage-1',
        artifactTypeId: '',
        originalFile: 'test.mp3',
      },
      retry: false,
    });
    expect(releaseUploadPending).toHaveBeenCalledWith('new-key');
    expect(removeMatchingPendingUploads).not.toHaveBeenCalled();
  });

  it('leaves it Upload Pending and keeps no localStorage row when the upload fails', async () => {
    putStatus = 500;
    const onTerminalFailure = jest.fn();
    const cb = run({ onTerminalFailure });
    await settle();

    // TT-7904: the status goes to cb as a field, for the drain to classify.
    expect(cb).toHaveBeenCalledWith(
      0,
      false,
      undefined,
      expect.any(String),
      500
    );
    expect(recordUploadPendingFailure).toHaveBeenCalledWith('new-key', '42');
    expect(settleUploadPending).not.toHaveBeenCalled();
    expect(appendPendingMediaUpload).not.toHaveBeenCalled();
    expect(updatePendingMediaUpload).not.toHaveBeenCalled();
    expect(onTerminalFailure).toHaveBeenCalledWith(
      expect.objectContaining({
        pendingRecord: expect.objectContaining({ id: 'new-key' }),
      })
    );
    expect(releaseUploadPending).toHaveBeenCalledWith('new-key');
  });

  describe('offline (localOnlyMedia)', () => {
    let onLine: jest.SpyInstance<boolean, []>;
    beforeEach(() => {
      onLine = jest
        .spyOn(window.navigator, 'onLine', 'get')
        .mockReturnValue(false);
      mockedAxios.post.mockImplementation(async () => {
        events.push('post');
        throw Object.assign(new Error('Network Error'), {
          isAxiosError: true,
        });
      });
    });
    afterEach(() => onLine.mockRestore());

    it('hands back the Upload Pending key without retrying', async () => {
      const cb = run();
      await settle();

      expect(events.filter((e) => e === 'post')).toHaveLength(1);
      expect(cb).toHaveBeenCalledWith(
        0,
        false,
        expect.objectContaining({
          uploadPendingKey: 'new-key',
          audioUrl: 'local-media:new-key',
          originalFile: 'test.mp3',
        }),
        expect.any(String),
        undefined
      );
    });

    it('does not hand back a key when the server rejected the upload', async () => {
      mockedAxios.post.mockImplementation(async () => {
        throw Object.assign(new Error('Bad Request'), {
          isAxiosError: true,
          response: { status: 400 },
        });
      });
      const cb = run();
      await settle();

      expect(cb).toHaveBeenCalledWith(
        0,
        false,
        undefined,
        expect.any(String),
        400
      );
    });

    it('reports a file it cannot send as the server would (TT-7904)', async () => {
      const cb = run({ record: { ...record, originalFile: 'notes.exe' } });
      await settle();

      expect(cb).toHaveBeenCalledWith(
        0,
        false,
        undefined,
        expect.stringContaining('unsupported'),
        415
      );
    });
  });

  it('reuses the blob already saved for this recording (TT-7365)', async () => {
    findUploadPendingKeyForIdentity.mockResolvedValue('earlier-key');
    run();
    await settle();

    expect(findUploadPendingKeyForIdentity).toHaveBeenCalledWith(
      'project-1',
      expect.objectContaining({ passageId: 'passage-1' }),
      expect.any(Number)
    );
    // A Save may carry new audio: no earlier PUT may be taken as its own.
    expect(saveUploadPendingBlob).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'earlier-key', isRetry: false })
    );
  });

  it('retries a queued blob under its own key', async () => {
    run({ pendingUploadIdToClearOnSuccess: 'queued-key' });
    await settle();

    expect(findUploadPendingKeyForIdentity).not.toHaveBeenCalled();
    expect(findPendingUploadIdForIdentity).not.toHaveBeenCalled();
    expect(saveUploadPendingBlob).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'queued-key', isRetry: true })
    );
    expect(settleUploadPending).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'queued-key' })
    );
  });

  describe('offline id (TT-7907)', () => {
    const offlineIdsSent = () =>
      mockedAxios.post.mock.calls.map(
        (c) =>
          (c[1] as { data: { attributes: Record<string, unknown> } }).data
            .attributes['offline-id']
      );

    it('sends the Upload Pending key as the offline id', async () => {
      run({ pendingUploadIdToClearOnSuccess: 'queued-key' });
      await settle();

      expect(offlineIdsSent()).toEqual(['queued-key']);
    });

    it('sends no offline id when the device save failed', async () => {
      saveUploadPendingBlob.mockRejectedValue(new Error('quota'));
      run();
      await settle();

      expect(offlineIdsSent()).toEqual([undefined]);
    });

    it('keeps the cloud row after a failed PUT, so the drain PUTs to it', async () => {
      // TT-7907: the drain's POST carries the same offline id and gets this
      // row back; deleting it would make the drain create a new row and send
      // the audio again.
      putStatus = 500;
      mockedAxios.delete.mockResolvedValue({} as never);
      run({ pendingUploadIdToClearOnSuccess: 'queued-key' });
      await settle();

      expect(mockedAxios.delete).not.toHaveBeenCalled();
      // The kept row is recorded so a discard of the take can delete it.
      expect(recordUploadPendingFailure).toHaveBeenCalledWith(
        'queued-key',
        '42'
      );
      expect(settleUploadPending).not.toHaveBeenCalled();
    });

    // A3: an expired presigned URL (S3 403) clears with a new POST.
    it('hands the drain no status for an S3 refusal, so the take is not parked', async () => {
      putStatus = 403;
      const cb = run({ pendingUploadIdToClearOnSuccess: 'queued-key' });
      await settle();

      expect(cb).toHaveBeenCalledWith(
        0,
        false,
        undefined,
        expect.stringContaining('(403)'),
        undefined
      );
    });

    it('notes the row the audio reached once the PUT finishes', async () => {
      // This also clears the kept cloud row: it now has audio.
      run({ pendingUploadIdToClearOnSuccess: 'queued-key' });
      await settle();

      expect(markUploadPendingAudioSent).toHaveBeenCalledWith(
        'queued-key',
        '42'
      );
    });

    it('skips the PUT when an earlier attempt already sent the audio to that row', async () => {
      // TT-7904: the earlier attempt's follow-up failed after its PUT.
      uploadPendingAudioSentTo.mockResolvedValue('42');
      const cb = run({ pendingUploadIdToClearOnSuccess: 'queued-key' });
      await settle();

      expect(XMLHttpRequest.prototype.send).not.toHaveBeenCalled();
      expect(cb).toHaveBeenCalledWith(
        0,
        true,
        expect.objectContaining({ stringId: '42' })
      );
      expect(settleUploadPending).toHaveBeenCalledWith(
        expect.objectContaining({ key: 'queued-key', mediafileId: '42' })
      );
    });

    it('still PUTs when the audio went to a different row', async () => {
      uploadPendingAudioSentTo.mockResolvedValue('41');
      run({ pendingUploadIdToClearOnSuccess: 'queued-key' });
      await settle();

      expect(XMLHttpRequest.prototype.send).toHaveBeenCalled();
    });

    it('still deletes the cloud row when the device save failed', async () => {
      // No Upload Pending key, so no offline id: nothing could find the row.
      saveUploadPendingBlob.mockRejectedValue(new Error('quota'));
      putStatus = 500;
      mockedAxios.delete.mockResolvedValue({} as never);
      run();
      await settle();

      expect(mockedAxios.delete).toHaveBeenCalledWith(
        'https://api.test/api/mediafiles/42',
        expect.anything()
      );
    });

    it('retries a lost response under the same offline id and settles one blob', async () => {
      // The server created row 42, but its response never arrived. The retry
      // carries the same offline id, so the server returns row 42 again.
      mockedAxios.post
        .mockImplementationOnce(async () => {
          throw Object.assign(new Error('Network Error'), {
            isAxiosError: true,
          });
        })
        .mockImplementationOnce(async () => vndResponse as never);
      const cb = run({ pendingUploadIdToClearOnSuccess: 'queued-key' });
      await settle();

      expect(offlineIdsSent()).toEqual(['queued-key', 'queued-key']);
      expect(cb).toHaveBeenCalledTimes(1);
      expect(cb).toHaveBeenCalledWith(
        0,
        true,
        expect.objectContaining({ stringId: '42' })
      );
      expect(settleUploadPending).toHaveBeenCalledTimes(1);
      expect(settleUploadPending).toHaveBeenCalledWith(
        expect.objectContaining({ key: 'queued-key', mediafileId: '42' })
      );
    });
  });

  it('shares the key of a take already uploading in this tab, making no copy', async () => {
    // TT-7904: a copy under a new key is a new offline id, so the server
    // would make a second mediafile for the same take.
    claimUploadPending.mockImplementation((key: string) => key !== 'busy-key');
    run({ pendingUploadIdToClearOnSuccess: 'busy-key' });
    await settle();

    // The running upload's blob is left alone: it may be settling.
    expect(saveUploadPendingBlob).not.toHaveBeenCalled();
    const offlineIds = mockedAxios.post.mock.calls.map(
      (c) =>
        (c[1] as { data: { attributes: Record<string, unknown> } }).data
          .attributes['offline-id']
    );
    expect(offlineIds).toEqual(['busy-key']);
    // Joined, then released: the running upload keeps its own claim.
    expect(joinUploadPending).toHaveBeenCalledWith('busy-key');
    expect(releaseUploadPending).toHaveBeenCalledWith('busy-key');
  });

  it('still uploads, and reports the problem, when the device save fails', async () => {
    saveUploadPendingBlob.mockRejectedValue(new Error('quota'));
    const cb = run();
    await settle();

    expect(logError).toHaveBeenCalled();
    expect(mockedAxios.post).toHaveBeenCalled();
    expect(cb).toHaveBeenCalledWith(0, true, expect.anything());
    expect(settleUploadPending).not.toHaveBeenCalled();
    expect(releaseUploadPending).toHaveBeenCalledWith('new-key');
  });

  it('keeps the blob claimed until it is marked Cloud-backed', async () => {
    // cb runs before settleUploadPending, so a drain sees this upload finish
    // before the Cloud-backed write commits. The claim stays held until that
    // write ends, so a second drain pass skips the blob instead of uploading
    // it again.
    let finishSettle!: () => void;
    settleUploadPending.mockReturnValue(
      new Promise<void>((resolve) => {
        finishSettle = resolve;
      })
    );
    const cb = run({ pendingUploadIdToClearOnSuccess: 'queued-key' });
    await settle();

    expect(cb).toHaveBeenCalledWith(0, true, expect.anything());
    expect(settleUploadPending).toHaveBeenCalled();
    expect(releaseUploadPending).not.toHaveBeenCalled();

    finishSettle();
    await settle();

    expect(releaseUploadPending).toHaveBeenCalledWith('queued-key');
  });

  it('keeps the blob Upload Pending when the success callback fails', async () => {
    const cb = jest.fn(() => Promise.reject(new Error('restore failed')));
    run({ cb });
    await settle();

    expect(settleUploadPending).not.toHaveBeenCalled();
    // TT-7904: reported, not swallowed.
    expect(logError).toHaveBeenCalledWith(
      'error',
      expect.anything(),
      'restore failed'
    );
  });

  it('does not save links on the device', async () => {
    run({
      record: { ...record, contentType: 'text/markdown' },
      files: [new File(['# hi'], 'note.md', { type: 'text/markdown' })],
      uploadType: UploadType.MarkDown,
    });
    await settle();

    expect(saveUploadPendingBlob).not.toHaveBeenCalled();
  });
});

// A project resource's section resources are made later, in the Configure
// step. A drain that uploaded it again would leave a server mediafile that no
// section resource points to, so it is never saved as Upload Pending.
describe('nextUpload never makes a project resource Upload Pending', () => {
  const runProjectResource = (
    extra: Partial<Parameters<typeof nextUpload>[0]> = {}
  ) => run({ uploadType: UploadType.ProjectResource, ...extra });

  it('does not save a project resource on the device', async () => {
    const cb = runProjectResource();
    await settle();

    expect(saveUploadPendingBlob).not.toHaveBeenCalled();
    expect(cb).toHaveBeenCalledWith(0, true, expect.anything());
    expect(settleUploadPending).not.toHaveBeenCalled();
  });

  it('deletes the cloud row and reports failure when its PUT fails', async () => {
    putStatus = 500;
    mockedAxios.delete.mockResolvedValue({} as never);
    const onTerminalFailure = jest.fn();
    const cb = runProjectResource({ onTerminalFailure });
    await settle();

    expect(saveUploadPendingBlob).not.toHaveBeenCalled();
    expect(recordUploadPendingFailure).not.toHaveBeenCalled();
    expect(onTerminalFailure).not.toHaveBeenCalled();
    expect(mockedAxios.delete).toHaveBeenCalledWith(
      'https://api.test/api/mediafiles/42',
      expect.anything()
    );
    expect(cb.mock.calls.at(-1)?.slice(0, 4)).toEqual([
      0,
      false,
      undefined,
      expect.any(String),
    ]);
  });

  it('reports failure, not a copy saved on the device, when offline', async () => {
    const onLine = jest
      .spyOn(window.navigator, 'onLine', 'get')
      .mockReturnValue(false);
    mockedAxios.post.mockImplementation(async () => {
      throw Object.assign(new Error('Network Error'), { isAxiosError: true });
    });
    const cb = runProjectResource();
    await settle();
    onLine.mockRestore();

    expect(saveUploadPendingBlob).not.toHaveBeenCalled();
    expect(cb.mock.calls.at(-1)?.slice(0, 4)).toEqual([
      0,
      false,
      undefined,
      expect.any(String),
    ]);
  });

  it.each([
    UploadType.Media,
    UploadType.Resource,
    UploadType.IntellectualProperty,
    UploadType.Graphic,
    UploadType.PdfResource,
  ])('still saves upload type %s as Upload Pending', async (uploadType) => {
    run({ uploadType });
    await settle();

    expect(saveUploadPendingBlob).toHaveBeenCalledWith(
      expect.objectContaining({
        request: expect.objectContaining({ uploadType }),
      })
    );
  });
});

describe('nextUpload keeps date-created stable across retries (TT-7922)', () => {
  const postedDateCreated = (call: number): unknown =>
    (
      mockedAxios.post.mock.calls[call]?.[1] as {
        data: { attributes: Record<string, unknown> };
      }
    ).data.attributes['date-created'];

  const savedRecord = (): typeof record =>
    (
      saveUploadPendingBlob.mock.calls[0]?.[0] as {
        request: { record: typeof record };
      }
    ).request.record;

  let now: jest.SpyInstance<number, []>;
  beforeEach(() => {
    now = jest.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 10, 1, 8));
  });

  it('stores the date-created it posts on the Upload Pending snapshot', async () => {
    putStatus = 500;
    run();
    await settle();

    expect(postedDateCreated(0)).toEqual(expect.any(String));
    expect(savedRecord().dateCreated).toBe(postedDateCreated(0));
  });

  it('posts the original date-created when the Upload Pending drain retries later', async () => {
    putStatus = 500;
    run();
    await settle();
    const first = postedDateCreated(0);

    // Drain an hour later from the saved snapshot, as useUploadPendingBlobUpload does.
    now.mockReturnValue(Date.UTC(2026, 10, 1, 9));
    putStatus = 200;
    run({
      record: savedRecord(),
      pendingUploadIdToClearOnSuccess: 'new-key',
    });
    await settle();

    const posts = mockedAxios.post.mock.calls.length;
    expect(postedDateCreated(posts - 1)).toBe(first);
  });
});
