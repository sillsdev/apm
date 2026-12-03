/* eslint-disable @typescript-eslint/no-require-imports */
import Axios from 'axios';
import { UploadType } from '../../components/UploadType';
import { type MediaFileAttributes } from '../../model';
import type { PendingUploadRecord } from './pendingMediaUploads';

// TT-7909: desktop Pending Uploads rows carry an offline id. Network drops
// during "Retry all" made the server create a second mediafile for the same
// take; with the offline id the server hands back the row it already made,
// and a row whose audio already reached S3 is not sent again.

jest.mock('../../../api-variable', () => ({
  API_CONFIG: { host: 'https://api.test', sizeLimit: '500' },
  isElectron: true,
}));
jest.mock('../../utils/typeLimit', () => ({ typeLimit: () => 500 }));
jest.mock('../../utils/evictMediaCache', () => ({
  evictMediaCache: jest.fn(async () => undefined),
}));
jest.mock('axios');
jest.mock('../../auth/bugsnagClient', () => ({}));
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

const { nextUpload } = require('./actions') as typeof import('./actions');
const { loadPendingMediaUploads } =
  require('./pendingMediaUploads') as typeof import('./pendingMediaUploads');

const mockedAxios = Axios as jest.Mocked<typeof Axios>;
const STORAGE_KEY = 'pendingMediaUploadsV1';

const record = {
  planId: '1',
  versionNumber: 1,
  originalFile: 'take.mp3',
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
        'original-file': 'take.mp3',
        'content-type': 'audio/mpeg',
        'audio-url': 'https://s3.example.com/take.mp3?signed',
      },
    },
  },
};

/** A staged desktop file: nextUpload reads its path as the local copy. */
const stagedFile = (bytes = 3) => {
  const file = new File([new Uint8Array(bytes)], 'take.mp3', {
    type: 'audio/mpeg',
  });
  Object.defineProperty(file, 'path', { value: '/media/take.mp3' });
  return file;
};

const seedRow = (row: Partial<PendingUploadRecord>) => {
  const full = {
    id: 'row-1',
    failedAt: '2026-01-01T00:00:00.000Z',
    localAbsolutePath: '/media/take.mp3',
    fileSize: 3,
    uploadType: UploadType.Media,
    record,
    ...row,
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify([full]));
};

const settle = async () => {
  for (let i = 0; i < 10; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

const upload = async (
  extra: Partial<Parameters<typeof nextUpload>[0]> = {}
) => {
  const cb = extra.cb ?? jest.fn();
  nextUpload({
    record,
    files: [stagedFile()],
    n: 0,
    token: 'token',
    offline: false,
    errorReporter: {} as never,
    uploadType: UploadType.Media,
    ...extra,
    cb,
  })(jest.fn());
  await settle();
  return cb;
};

/** A dialog Retry of the row: nextUpload gets the row id to clear. */
const retry = (extra: Partial<Parameters<typeof nextUpload>[0]> = {}) =>
  upload({ pendingUploadIdToClearOnSuccess: 'row-1', ...extra });

const offlineIdsSent = () =>
  mockedAxios.post.mock.calls.map(
    (c) =>
      (c[1] as { data: { attributes: Record<string, unknown> } }).data
        .attributes['offline-id']
  );

const networkDrop = () => {
  throw Object.assign(new Error('Network Error'), { isAxiosError: true });
};

let puts = 0;
let onLine: jest.SpyInstance<boolean, []>;

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  puts = 0;
  onLine = jest.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true);
  mockedAxios.post.mockImplementation(async () => vndResponse as never);
  const xhrProto = XMLHttpRequest.prototype;
  jest.spyOn(xhrProto, 'open').mockImplementation(() => undefined);
  jest.spyOn(xhrProto, 'send').mockImplementation(function (
    this: XMLHttpRequest
  ) {
    puts += 1;
    Object.defineProperty(this, 'status', { value: 200, configurable: true });
    if (this.onload) this.onload(new ProgressEvent('load'));
  });
  jest.spyOn(xhrProto, 'setRequestHeader').mockImplementation(() => undefined);
});

afterEach(() => {
  onLine.mockRestore();
  jest.restoreAllMocks();
});

describe('desktop Pending Uploads offline id (TT-7909)', () => {
  it('a first upload sends its row offline id, PUTs once and clears the row', async () => {
    const cb = await upload();

    const [sent] = offlineIdsSent();
    expect(typeof sent).toBe('string');
    expect(sent).not.toBe('');
    expect(puts).toBe(1);
    expect(cb).toHaveBeenCalledWith(0, true, expect.anything());
    expect(loadPendingMediaUploads()).toEqual([]);
  });

  it('a retry after a lost POST response sends the same offline id', async () => {
    seedRow({ offlineId: 'oid-1' });
    // Retry all: the server makes the row, then the network drops.
    onLine.mockReturnValue(false);
    mockedAxios.post.mockImplementationOnce(async () => networkDrop());
    await retry();
    expect(loadPendingMediaUploads()).toHaveLength(1);

    onLine.mockReturnValue(true);
    const cb = await retry();

    expect(offlineIdsSent()).toEqual(['oid-1', 'oid-1']);
    expect(puts).toBe(1);
    expect(cb).toHaveBeenLastCalledWith(0, true, expect.anything());
    expect(loadPendingMediaUploads()).toEqual([]);
  });

  it('a retry after a finished PUT does not send the audio again', async () => {
    seedRow({ offlineId: 'oid-1' });
    // The PUT finished, but the follow-up (pull / restore) failed, so the
    // row stays for another retry.
    await retry({
      cb: jest.fn(() => Promise.reject(new Error('pull failed'))),
    });
    expect(puts).toBe(1);
    expect(loadPendingMediaUploads()).toHaveLength(1);

    const cb = await retry();

    expect(offlineIdsSent()).toEqual(['oid-1', 'oid-1']);
    expect(puts).toBe(1);
    expect(cb).toHaveBeenLastCalledWith(
      0,
      true,
      expect.objectContaining({ stringId: '42' })
    );
    expect(loadPendingMediaUploads()).toEqual([]);
  });

  it('a PUT lost to the drop is sent again to the same row, not a new one', async () => {
    // The TT-7909 case: the POST made row 42, the network dropped during the
    // PUT, and the cleanup could not delete row 42 while offline.
    seedRow({ offlineId: 'oid-1' });
    let failPut = true;
    jest.spyOn(XMLHttpRequest.prototype, 'send').mockImplementation(function (
      this: XMLHttpRequest
    ) {
      puts += 1;
      if (failPut) {
        if (this.onerror) this.onerror(new ProgressEvent('error'));
        return;
      }
      Object.defineProperty(this, 'status', {
        value: 200,
        configurable: true,
      });
      if (this.onload) this.onload(new ProgressEvent('load'));
    });
    mockedAxios.delete.mockImplementation(async () => networkDrop());
    await retry();
    expect(loadPendingMediaUploads()).toHaveLength(1);

    failPut = false;
    puts = 0;
    const cb = await retry();

    expect(new Set(offlineIdsSent())).toEqual(new Set(['oid-1']));
    expect(puts).toBe(1);
    expect(cb).toHaveBeenLastCalledWith(
      0,
      true,
      expect.objectContaining({ stringId: '42' })
    );
    expect(loadPendingMediaUploads()).toEqual([]);
  });

  describe('failed PUT cleanup (TT-7907)', () => {
    /** PUTs fail with the network until the returned switch is flipped. */
    const putsFailUntilRestored = () => {
      const state = { failing: true };
      jest.spyOn(XMLHttpRequest.prototype, 'send').mockImplementation(function (
        this: XMLHttpRequest
      ) {
        puts += 1;
        if (state.failing) {
          if (this.onerror) this.onerror(new ProgressEvent('error'));
          return;
        }
        Object.defineProperty(this, 'status', {
          value: 200,
          configurable: true,
        });
        if (this.onload) this.onload(new ProgressEvent('load'));
      });
      return state;
    };

    beforeEach(() => {
      mockedAxios.delete.mockResolvedValue({} as never);
    });

    it('keeps the cloud row, so the retry PUTs to that row once', async () => {
      seedRow({ offlineId: 'oid-1' });
      const network = putsFailUntilRestored();
      const onTerminalFailure = jest.fn();
      await retry({ onTerminalFailure });

      expect(mockedAxios.delete).not.toHaveBeenCalled();
      expect(onTerminalFailure).toHaveBeenCalledWith(
        expect.objectContaining({
          cloudRowDeleted: false,
          failedRemoteMediaId: undefined,
        })
      );
      expect(loadPendingMediaUploads()).toHaveLength(1);

      network.failing = false;
      puts = 0;
      const cb = await retry();

      expect(offlineIdsSent()).toEqual(['oid-1', 'oid-1']);
      expect(puts).toBe(1);
      expect(cb).toHaveBeenLastCalledWith(
        0,
        true,
        expect.objectContaining({ stringId: '42' })
      );
      expect(mockedAxios.delete).not.toHaveBeenCalled();
    });

    it('records the kept cloud row on the Pending Uploads row', async () => {
      seedRow({ offlineId: 'oid-1' });
      putsFailUntilRestored();

      await retry();

      expect(loadPendingMediaUploads()[0].keptMediafileId).toBe('42');
    });

    it('a retry whose PUT finishes clears the kept cloud row', async () => {
      seedRow({ offlineId: 'oid-1', keptMediafileId: '42' });
      // The PUT lands but the follow-up fails, so the row stays pending.
      await retry({
        cb: jest.fn(() => Promise.reject(new Error('pull failed'))),
      });

      const [row] = loadPendingMediaUploads();
      expect(row.keptMediafileId).toBeUndefined();
      expect(row.audioSentTo).toBe('42');
    });

    it('still deletes the cloud row of an upload with no offline id', async () => {
      // A first project-resource upload is never queued, so it has no
      // Pending Uploads row and no offline id.
      putsFailUntilRestored();
      await upload({ uploadType: UploadType.ProjectResource });

      expect(offlineIdsSent()).toEqual([undefined]);
      expect(mockedAxios.delete).toHaveBeenCalledWith(
        'https://api.test/api/mediafiles/42',
        expect.anything()
      );
    });
  });

  it('PUTs again when the retry gets back a different row', async () => {
    seedRow({ offlineId: 'oid-1', audioSentTo: '41' });

    await retry();

    expect(puts).toBe(1);
  });

  it('gives a row from an older version an offline id and keeps it', async () => {
    seedRow({});
    onLine.mockReturnValue(false);
    mockedAxios.post.mockImplementationOnce(async () => networkDrop());

    await retry();

    const [row] = loadPendingMediaUploads();
    expect(row.offlineId).toEqual(expect.any(String));
    expect(offlineIdsSent()).toEqual([row.offlineId]);
  });

  it('a new recording saved over a row gets its own offline id and is sent', async () => {
    // Save (not Retry) of a re-recorded take with the same identity reuses
    // the row (TT-7365); its audio differs, so the old offline id and the
    // finished-PUT note must not carry over.
    seedRow({ offlineId: 'oid-1', audioSentTo: '42' });

    await upload({ files: [stagedFile(5)] });

    const [sent] = offlineIdsSent();
    expect(sent).not.toBe('oid-1');
    expect(puts).toBe(1);
  });
});
