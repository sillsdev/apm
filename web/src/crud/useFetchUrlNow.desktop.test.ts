// Desktop saves a download under the name playback and the missing-files scan
// look for: the record's plan slug, not the signed url's S3 folder (PR 920).
const mockTryDownload = jest.fn();
const mockCheckPath = jest.fn();
const mockMedia = {
  type: 'mediafile',
  id: 'mf-guid',
  attributes: { s3file: 'take.mp3', originalFile: 'take.mp3' },
  relationships: { plan: { data: { type: 'plan', id: 'plan-1' } } },
};
const mockPlan = {
  type: 'plan',
  id: 'plan-1',
  attributes: { slug: '42_Luke' },
};

jest.mock('../../api-variable', () => ({
  isElectron: true,
  API_CONFIG: { offlineData: 'offline' },
}));
jest.mock('../utils/axios', () => ({
  axiosGet: async () => ({
    data: { attributes: { 'audio-url': 'https://s3/org/other/take.mp3' } },
  }),
}));
jest.mock('../utils/tryDownload', () => ({
  tryDownload: (...args: unknown[]) => mockTryDownload(...args),
}));
jest.mock('../utils/dataPath', () => ({
  ...jest.requireActual('../utils/dataPath'),
  dataPath: async (url: string) => {
    mockCheckPath(url);
    return url;
  },
}));
jest.mock('../utils/downloadCloudMediaToLocalBlob', () => ({
  downloadCloudMediaToLocalBlob: jest.fn(),
}));
jest.mock('../utils/isLocalMediaMissing', () => ({
  isLocalMediaMissing: jest.fn(),
}));
jest.mock('../utils/storageRoom', () => ({ hasStorageRoomFor: jest.fn() }));
jest.mock('../utils/httpError', () => ({ isUnauthorized: () => false }));
jest.mock('../utils/logErrorService', () => ({ logError: jest.fn() }));
jest.mock('../store/AxiosStatus', () => ({
  errStatus: () => ({ errMsg: '' }),
}));
jest.mock('./mediafileProject', () => ({ resolveMediafileProject: jest.fn() }));
jest.mock('./localMediaBlobIds', () => ({ localMediaBlobIds: jest.fn() }));
jest.mock('./remoteId', () => ({ remoteIdGuid: () => 'mf-guid' }));
jest.mock('./tryFindRecord', () => ({
  findRecord: (_memory: unknown, type: string) =>
    type === 'plan' ? mockPlan : mockMedia,
}));
jest.mock('../context/useGlobal', () => ({
  useGlobal: (key: string) => [key === 'memory' ? {} : undefined, jest.fn()],
  useGetGlobal: () => () => undefined,
}));
jest.mock('../context/TokenProvider', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    TokenContext: React.createContext({ state: { accessToken: 'tok' } }),
  };
});
jest.mock('react-redux', () => ({
  useSelector: () => ({}),
  shallowEqual: jest.fn(),
}));
jest.mock('../selector', () => ({ sharedSelector: jest.fn() }));

import { act, renderHook } from '@testing-library/react';
import type Memory from '@orbit/memory';
import type { IPlanMedia } from '.';
import { checkOnDevice } from '../utils/mediaOnDevice';
import { useFetchUrlNow } from './useFetchUrlNow';

it('downloads and scans for a file under the same plan-slugged name', async () => {
  mockTryDownload.mockResolvedValue({ ok: true, path: 'media/saved.mp3' });
  const { result } = renderHook(() => useFetchUrlNow());

  let path = '';
  await act(async () => {
    path = await result.current({ id: '42', cancelled: () => false });
  });
  await checkOnDevice(
    { plan: 'plan-1', media: mockMedia } as unknown as IPlanMedia,
    {} as Memory,
    'test'
  );

  expect(path).toBe('media/saved.mp3');
  expect(mockTryDownload).toHaveBeenCalledWith(
    'https://s3/org/other/take.mp3',
    'take_42_Luke.mp3'
  );
  expect(mockCheckPath).toHaveBeenCalledWith('take_42_Luke.mp3');
});
