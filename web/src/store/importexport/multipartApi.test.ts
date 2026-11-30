import Axios from 'axios';
import { MultipartHttpError, createMultipartApi } from './multipartApi';

jest.mock('axios');

const post = Axios.post as jest.MockedFunction<typeof Axios.post>;

describe('createMultipartApi', () => {
  it('reads a refreshed part URL from the Fileresponse fileURL field', async () => {
    post.mockResolvedValueOnce({
      data: { message: 'sync.itf', fileURL: 'https://s3/new', status: 200 },
    });

    const url = await createMultipartApi('tok').partUrl({
      filename: 'sync.itf',
      uploadId: 'u1',
      partNumber: 3,
    });

    expect(url).toBe('https://s3/new');
    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/s3Files\/multipart\/part$/),
      {
        uploadId: 'u1',
        filename: 'sync.itf',
        folder: 'imports',
        partNumber: 3,
      },
      { headers: { Authorization: 'Bearer tok' } }
    );
  });

  it('rejects a part URL response without a URL', async () => {
    post.mockResolvedValueOnce({ data: { message: 'oops', status: 200 } });

    await expect(
      createMultipartApi('tok').partUrl({
        filename: 'sync.itf',
        uploadId: 'u1',
        partNumber: 1,
      })
    ).rejects.toThrow(/part URL/);
  });

  it('rejects an initiate response with the wrong shape', async () => {
    post.mockResolvedValueOnce({ data: { uploadId: 'u1', parts: 'x' } });

    await expect(
      createMultipartApi('tok').initiate({
        filename: 'sync.itf',
        contentType: 'application/zip',
        parts: 1,
      })
    ).rejects.toThrow(/initiate/);
  });

  it('turns an S3 error carried in a 200 complete response into a status error', async () => {
    post.mockResolvedValueOnce({
      data: { message: 'The specified upload does not exist', status: 404 },
    });

    const err = await createMultipartApi('tok')
      .complete({ uploadId: 'u1', key: 'imports/a.itf', parts: [] })
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(MultipartHttpError);
    expect((err as MultipartHttpError).status).toBe(404);
  });

  it('accepts the 204 S3 returns for a successful abort', async () => {
    post.mockResolvedValueOnce({ data: { message: 'k', status: 204 } });

    await expect(
      createMultipartApi('tok').abort({ uploadId: 'u1', key: 'imports/a.itf' })
    ).resolves.toBeUndefined();
  });
});
