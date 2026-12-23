const mockDownloadCloudMediaToLocalBlob = jest.fn();
const mockIsLocalMediaMissing = jest.fn();

jest.mock('../utils/downloadCloudMediaToLocalBlob', () => ({
  downloadCloudMediaToLocalBlob: (...args: unknown[]) =>
    mockDownloadCloudMediaToLocalBlob(...args),
}));
jest.mock('../utils/isLocalMediaMissing', () => ({
  isLocalMediaMissing: (...args: unknown[]) => mockIsLocalMediaMissing(...args),
}));

import { saveStreamedMedia } from './saveStreamedMedia';

const props = {
  mediafileId: 'mf-guid',
  projectId: 'proj-1',
  audioUrl: 'https://s3.example/a.ogg?sig=1',
  blobIds: ['mf-guid', '42'],
  reporter: 'reporter',
};

describe('saveStreamedMedia', () => {
  beforeEach(() => {
    mockDownloadCloudMediaToLocalBlob.mockReset();
    mockIsLocalMediaMissing.mockReset();
    mockIsLocalMediaMissing.mockResolvedValue(true);
    mockDownloadCloudMediaToLocalBlob.mockResolvedValue({
      ok: true,
      path: 'local-media:mf-guid',
    });
  });

  it('downloads the streamed url into a Cloud-backed blob of its project', async () => {
    await expect(saveStreamedMedia(props)).resolves.toEqual({
      ok: true,
      path: 'local-media:mf-guid',
    });
    expect(mockIsLocalMediaMissing).toHaveBeenCalledWith(
      ['mf-guid', '42'],
      'reporter'
    );
    expect(mockDownloadCloudMediaToLocalBlob).toHaveBeenCalledWith({
      mediafileId: 'mf-guid',
      projectId: 'proj-1',
      audioUrl: props.audioUrl,
      reporter: 'reporter',
    });
  });

  it('downloads nothing when the device already has a copy', async () => {
    mockIsLocalMediaMissing.mockResolvedValue(false);

    await expect(saveStreamedMedia(props)).resolves.toEqual({
      ok: true,
      path: 'local-media:mf-guid',
    });
    expect(mockDownloadCloudMediaToLocalBlob).not.toHaveBeenCalled();
  });

  it('downloads once when two players save the same take', async () => {
    await Promise.all([saveStreamedMedia(props), saveStreamedMedia(props)]);

    expect(mockDownloadCloudMediaToLocalBlob).toHaveBeenCalledTimes(1);
  });

  it('passes a failed download back', async () => {
    mockDownloadCloudMediaToLocalBlob.mockResolvedValue({
      ok: false,
      path: props.audioUrl,
    });

    await expect(saveStreamedMedia(props)).resolves.toEqual({
      ok: false,
      path: props.audioUrl,
    });
  });
});
