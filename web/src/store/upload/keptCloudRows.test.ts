import Axios from 'axios';
import { flushKeptRowDeletes } from './flushKeptRowDeletes';
import {
  isServerMediafileId,
  pendingKeptRowDeletes,
  queueKeptRowDelete,
} from './keptCloudRows';

// TT-7907: a failed PUT keeps the server mediafile (its POST carried an
// offline-id). When the user drops the take, that row is deleted; deletes
// that can't reach the server are kept and retried.

jest.mock('../../../api-variable', () => ({
  API_CONFIG: { host: 'https://api.test' },
}));
jest.mock('axios');
jest.mock('../../auth/bugsnagClient', () => ({}));
jest.mock('../../utils/logErrorService', () => ({
  logError: jest.fn(),
  Severity: { info: 0, error: 1 },
}));

const mockedAxios = Axios as jest.Mocked<typeof Axios>;
const STORAGE_KEY = 'keptCloudRowDeletesV1';

const deletedUrls = () => mockedAxios.delete.mock.calls.map((c) => c[0]);

const httpError = (status?: number) =>
  Object.assign(new Error('request failed'), {
    isAxiosError: true,
    ...(status ? { response: { status } } : {}),
  });

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  mockedAxios.delete.mockResolvedValue({} as never);
});

describe('isServerMediafileId', () => {
  it('accepts a numeric id only', () => {
    expect(isServerMediafileId('42')).toBe(true);
    expect(isServerMediafileId('')).toBe(false);
    expect(isServerMediafileId('abc')).toBe(false);
    expect(isServerMediafileId(42)).toBe(false);
    expect(isServerMediafileId(undefined)).toBe(false);
  });
});

describe('kept cloud row deletes', () => {
  it('deletes exactly the queued row', async () => {
    queueKeptRowDelete('42');

    await flushKeptRowDeletes('token');

    expect(deletedUrls()).toEqual(['https://api.test/api/mediafiles/42']);
    expect(mockedAxios.delete.mock.calls[0][1]).toEqual({
      headers: { Authorization: 'Bearer token' },
    });
    expect(pendingKeptRowDeletes()).toEqual([]);
  });

  it('does nothing when nothing is queued', async () => {
    await flushKeptRowDeletes('token');
    expect(mockedAxios.delete).not.toHaveBeenCalled();
  });

  it('treats a row that is already gone as deleted', async () => {
    queueKeptRowDelete('42');
    mockedAxios.delete.mockRejectedValue(httpError(404));

    await flushKeptRowDeletes('token');

    expect(pendingKeptRowDeletes()).toEqual([]);
  });

  it('keeps a delete that could not reach the server and retries it', async () => {
    queueKeptRowDelete('42');
    mockedAxios.delete.mockRejectedValueOnce(httpError());

    await flushKeptRowDeletes('token');
    expect(pendingKeptRowDeletes()).toEqual(['42']);

    await flushKeptRowDeletes('token');
    expect(deletedUrls()).toEqual([
      'https://api.test/api/mediafiles/42',
      'https://api.test/api/mediafiles/42',
    ]);
    expect(pendingKeptRowDeletes()).toEqual([]);
  });

  it('keeps a delete the server failed', async () => {
    queueKeptRowDelete('42');
    mockedAxios.delete.mockRejectedValue(httpError(500));

    await flushKeptRowDeletes('token');

    expect(pendingKeptRowDeletes()).toEqual(['42']);
  });

  it('keeps a delete refused for an expired sign-in', async () => {
    queueKeptRowDelete('42');
    mockedAxios.delete.mockRejectedValue(httpError(401));

    await flushKeptRowDeletes('token');

    expect(pendingKeptRowDeletes()).toEqual(['42']);
  });

  it('drops a delete the server will never allow, so it is not retried forever', async () => {
    queueKeptRowDelete('42');
    mockedAxios.delete.mockRejectedValue(httpError(403));

    await flushKeptRowDeletes('token');

    expect(pendingKeptRowDeletes()).toEqual([]);
  });

  it('does not send without a token', async () => {
    queueKeptRowDelete('42');

    await flushKeptRowDeletes('');

    expect(mockedAxios.delete).not.toHaveBeenCalled();
    expect(pendingKeptRowDeletes()).toEqual(['42']);
  });

  it('queues each row once and ignores ids that are not server ids', () => {
    queueKeptRowDelete('42');
    queueKeptRowDelete('42');
    queueKeptRowDelete('not-a-row');
    expect(pendingKeptRowDeletes()).toEqual(['42']);
  });

  it('ignores a malformed stored list', () => {
    localStorage.setItem(STORAGE_KEY, '{"x":1}');
    expect(pendingKeptRowDeletes()).toEqual([]);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(['42', 7, 'x']));
    expect(pendingKeptRowDeletes()).toEqual(['42']);
  });
});
