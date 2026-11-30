// TT-7916: playing a take this device uploaded uses the blob it already has.
// The upload re-keys that blob to the server id and keeps the Upload Pending
// key as clientTempId, but the Orbit record that plays it has a different id:
// a new Orbit id for an online upload, and for a drained take the pulled
// server row, which names the key only as offlineId (TT-7907).
import Memory from '@orbit/memory';
import {
  RecordKeyMap,
  RecordSchema,
  type InitializedRecord,
} from '@orbit/records';
import type { LocalMediaBlobRecord } from '../utils/localMediaBlobStore';

// In-memory stand-in for the IndexedDB store: a row is found by its key or
// by the clientTempId it was saved under, as the real store does.
let mockRows: LocalMediaBlobRecord[] = [];
const mockFindRow = (id: string) =>
  mockRows.find((r) => r.key === id || r.clientTempId === id);
const mockAxiosGet = jest.fn();
const mockDownload = jest.fn();
let mockMemory: Memory | undefined;

jest.mock('../../api-variable', () => ({ isElectron: false }));
jest.mock('../utils/localMediaBlobStore', () => ({
  getLocalMediaBlob: async (...ids: string[]) =>
    ids.map(mockFindRow).find(Boolean),
  touchLocalMediaBlob: async (id: string) => mockFindRow(id),
}));
jest.mock('../utils/logErrorService', () => ({
  logError: jest.fn(),
  Severity: { info: 0, error: 1, retry: 2 },
}));
jest.mock('../utils/axios', () => ({
  axiosGet: (...args: unknown[]) => mockAxiosGet(...args),
}));
jest.mock('../utils/downloadCloudMediaToLocalBlob', () => ({
  downloadCloudMediaToLocalBlob: (...args: unknown[]) => mockDownload(...args),
}));
// Like the real resolver: the server id fetchUrl receives maps to the Orbit id.
jest.mock('./mediafileProject', () => ({
  resolveMediafileProject: (id: string, memory: Memory) => ({
    mediafileId: memory.keyMap?.keyToId('mediafile', 'remoteId', id) ?? id,
    projectId: 'proj-1',
  }),
}));
jest.mock('../crud', () => ({
  remoteIdGuid: jest.fn(),
  remoteId: () => '1234',
}));
jest.mock('../utils/tryDownload', () => ({ tryDownload: jest.fn() }));
jest.mock('../utils/httpError', () => ({ isUnauthorized: () => false }));
jest.mock('../store/AxiosStatus', () => ({
  errStatus: () => ({ errMsg: '' }),
}));
jest.mock('../utils/dataPath', () => ({ dataPath: jest.fn(), PathType: {} }));
jest.mock('../utils', () => ({
  infoMsg: jest.fn(),
  logError: jest.fn(),
  Severity: { info: 0, error: 1, retry: 2 },
}));
jest.mock('../context/useGlobal', () => ({
  useGlobal: (key: string) => [
    key === 'memory' ? mockMemory : undefined,
    jest.fn(),
  ],
  useGetGlobal: () => (key: string) =>
    key === 'project' ? 'proj-1' : undefined,
}));
jest.mock('../context/TokenProvider', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    TokenContext: React.createContext({ state: { accessToken: 'tok' } }),
  };
});
jest.mock('react-redux', () => ({
  useSelector: () => ({ expiredToken: 'expired' }),
  shallowEqual: jest.fn(),
}));
jest.mock('../selector', () => ({ sharedSelector: jest.fn() }));

import { act, renderHook, waitFor } from '@testing-library/react';
import { MediaSt, useFetchMediaUrl } from './useFetchMediaUrl';
import { useFetchUrlNow } from './useFetchUrlNow';

const KEY = 'upload-pending-key';
const ORBIT_ID = 'b6c1e2f0-0000-4000-8000-000000000001';
const REMOTE_ID = '1234';

const schema = new RecordSchema({
  models: {
    mediafile: {
      keys: { remoteId: {} },
      attributes: { offlineId: { type: 'string' } },
    },
  },
});

const memoryWith = async (record: InitializedRecord) => {
  const memory = new Memory({ schema, keyMap: new RecordKeyMap() });
  await memory.sync((t) => t.addRecord(record));
  return memory;
};

/** The server row the drain pulls in for a take sent with offline-id KEY. */
const drainedTake: InitializedRecord = {
  type: 'mediafile',
  id: ORBIT_ID,
  keys: { remoteId: REMOTE_ID },
  attributes: { offlineId: KEY },
};

/** An online upload's record: a fresh Orbit id and no offline id. */
const onlineUpload: InitializedRecord = {
  type: 'mediafile',
  id: ORBIT_ID,
  keys: { remoteId: REMOTE_ID },
};

const row = (
  over: Pick<LocalMediaBlobRecord, 'key' | 'status'> &
    Partial<LocalMediaBlobRecord>
): LocalMediaBlobRecord => ({
  clientTempId: KEY,
  projectId: 'proj-1',
  blob: new Blob(['take'], { type: 'audio/webm' }),
  contentType: 'audio/webm',
  size: 4,
  createdAt: 1,
  retryCount: 0,
  ...over,
});

/** settleUploadPending re-keys the blob to the server id it confirmed. */
const settledBlob = row({
  key: REMOTE_ID,
  mediafileId: REMOTE_ID,
  status: 'cloudBacked',
});

describe('playing a take this device uploaded (TT-7916)', () => {
  const createObjectURL = jest.fn();

  beforeAll(() => {
    // jsdom has no object-url support.
    Object.assign(URL, { createObjectURL, revokeObjectURL: jest.fn() });
  });

  beforeEach(() => {
    mockRows = [];
    mockAxiosGet.mockReset().mockResolvedValue({
      data: { attributes: { 'audio-url': 'https://cdn.example/a.webm' } },
    });
    // Like the real download: stores a Cloud-backed copy under the Orbit id.
    mockDownload.mockReset().mockImplementation(async () => {
      mockRows.push(
        row({ key: ORBIT_ID, clientTempId: undefined, status: 'cloudBacked' })
      );
      return { ok: true, path: `local-media:${ORBIT_ID}` };
    });
    createObjectURL.mockReset().mockReturnValue('blob:local-take');
  });

  const play = async () => {
    const { result } = renderHook(() => useFetchMediaUrl());
    act(() => result.current.fetchMediaUrl({ id: ORBIT_ID }));
    await waitFor(() =>
      expect(result.current.mediaState.status).toBe(MediaSt.FETCHED)
    );
    return result.current.mediaState.url;
  };

  it.each([
    ['a drained take', drainedTake],
    ['an online upload', onlineUpload],
  ])(
    'plays %s from the blob the upload kept, without a download',
    async (_label, record) => {
      mockMemory = await memoryWith(record);
      mockRows = [settledBlob];

      expect(await play()).toBe('blob:local-take');
      expect(createObjectURL).toHaveBeenCalledWith(settledBlob.blob);
      expect(mockAxiosGet).not.toHaveBeenCalled();
      expect(mockDownload).not.toHaveBeenCalled();
    }
  );

  it('plays a drained take whose blob is still under the Upload Pending key', async () => {
    // The drain pulls the server row before it marks the blob Cloud-backed.
    mockMemory = await memoryWith(drainedTake);
    const pending = row({ key: KEY, status: 'uploadPending' });
    mockRows = [pending];

    expect(await play()).toBe('blob:local-take');
    expect(createObjectURL).toHaveBeenCalledWith(pending.blob);
    expect(mockDownload).not.toHaveBeenCalled();
  });

  it('background fill does not download a second copy of a drained take', async () => {
    mockMemory = await memoryWith(drainedTake);
    mockRows = [settledBlob];
    const { result } = renderHook(() => useFetchUrlNow());

    await act(async () => {
      await result.current({
        id: REMOTE_ID,
        cancelled: () => false,
        persistOnly: true,
      });
    });

    expect(mockAxiosGet).not.toHaveBeenCalled();
    expect(mockDownload).not.toHaveBeenCalled();
  });

  it('still downloads media this device has no blob for', async () => {
    mockMemory = await memoryWith(drainedTake);

    await play();

    expect(mockDownload).toHaveBeenCalled();
  });
});
