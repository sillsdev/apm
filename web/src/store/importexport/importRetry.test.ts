/* eslint-disable @typescript-eslint/no-require-imports */
import Axios from 'axios';
import { IMPORT_ERROR, IMPORT_SUCCESS } from './types';

jest.mock('../../../api-variable', () => ({
  API_CONFIG: { host: 'https://api.test' },
}));
jest.mock('axios', () => ({
  ...jest.requireActual('axios'),
  get: jest.fn(),
  put: jest.fn(),
  isAxiosError: jest.fn(),
}));
jest.mock('../../utils', () => ({
  logError: jest.fn(),
  orbitInfo: jest.fn(),
  Severity: { error: 'error', retry: 'retry' },
}));
jest.mock('../../utils/axios', () => ({ axiosPost: jest.fn() }));
jest.mock('../../crud', () => ({
  remoteIdGuid: jest.fn(),
  related: jest.fn(),
  insertData: jest.fn(),
  remoteId: jest.fn(),
  findRecord: jest.fn(),
  mediaArtifacts: jest.fn(),
  ArtifactTypeSlug: {},
  VernacularTag: '',
}));
jest.mock('../../crud/updateBackTranslationType', () => ({
  updateBackTranslationType: jest.fn(),
}));
jest.mock('../../crud/updateConsultantWorkflowStep', () => ({
  updateConsultantWorkflowStep: jest.fn(),
}));
jest.mock('./electronExport', () => ({ electronExport: jest.fn() }));
jest.mock('../../serializers/getSerializer', () => ({
  getDocSerializer: jest.fn(),
}));
jest.mock('../../schema', () => ({ requestedSchema: 1 }));

const { importFromExternal } =
  require('./actions') as typeof import('./actions');

const mockedAxios = Axios as jest.Mocked<typeof Axios>;

// the signed-URL upload goes through XMLHttpRequest; succeed immediately
class UploadOk {
  status = 200;
  onload: (() => void) | null = null;
  open = jest.fn();
  setRequestHeader = jest.fn();
  send() {
    this.onload?.();
  }
}

describe('importFromExternal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    global.XMLHttpRequest = UploadOk as unknown as typeof XMLHttpRequest;
    mockedAxios.get.mockResolvedValue({
      data: { fileURL: 'https://s3.test/up', contentType: 'x', message: 'f' },
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('a 503 response retries instead of reporting an import error', async () => {
    mockedAxios.put
      .mockResolvedValueOnce({
        data: { status: 503, message: 'database connection dropped' },
      })
      .mockResolvedValueOnce({ data: { status: 200, message: 'done' } });

    const dispatch = jest.fn();
    const run = importFromExternal({
      files: [new File(['x'], 'p.ptf')],
      teamId: 1,
      token: 'tok',
      errorReporter: {},
      pendingmsg: 'Importing',
      fileProcessingMsg: '{0}/{1}',
      completemsg: 'Imported',
      newTeamChainFailed: 'no team',
    })(dispatch);
    await jest.runAllTimersAsync();
    await run;

    const types = dispatch.mock.calls.map((c) => c[0].type);
    expect(types).toContain(IMPORT_SUCCESS);
    expect(types).not.toContain(IMPORT_ERROR);
    expect(mockedAxios.put).toHaveBeenCalledTimes(2);
  });
});
