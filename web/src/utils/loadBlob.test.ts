import { loadBlobAsync } from './loadBlob';

describe('loadBlobAsync', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('does not retry when S3 returns NoSuchKey', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      statusText: 'Not Found',
      text: async () =>
        '<Error><Code>NoSuchKey</Code><Message>The specified key does not exist.</Message></Error>',
    });
    global.fetch = fetchMock as typeof fetch;

    await expect(
      loadBlobAsync('https://bucket.s3.amazonaws.com/AI/missing.wav')
    ).rejects.toThrow('NoSuchKey');

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('fetches blob: urls (web Local Media Blob) instead of reading via ipc', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(['ogg-bytes'], { type: 'audio/ogg' }),
    });
    global.fetch = fetchMock as typeof fetch;

    const blob = await loadBlobAsync(
      'blob:http://localhost:3000/349d386c-44ac-446b-b72e-034bd7104dd8'
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(blob?.size).toBe('ogg-bytes'.length);
    expect(blob?.type).toBe('audio/ogg');
  });

  it('returns empty HTTP downloads without retrying', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob([], { type: 'audio/wav' }),
    });
    global.fetch = fetchMock as typeof fetch;

    const blob = await loadBlobAsync(
      'https://bucket.s3.amazonaws.com/empty.wav'
    );

    expect(blob?.size).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries transient server errors', async () => {
    jest.useFakeTimers();
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
        text: async () => '',
      })
      .mockResolvedValueOnce({
        ok: true,
        blob: async () => new Blob(['ok'], { type: 'audio/wav' }),
      });
    global.fetch = fetchMock as typeof fetch;

    const promise = loadBlobAsync('https://bucket.s3.amazonaws.com/ok.wav');
    await jest.runAllTimersAsync();
    const blob = await promise;

    expect(blob).toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    jest.useRealTimers();
  });

  it('rejects a non-URL path on web without retrying', async () => {
    jest.useFakeTimers();
    const fetchMock = jest.fn();
    global.fetch = fetchMock as typeof fetch;

    await expect(
      loadBlobAsync('local-media:22d37362-1111-2222-3333-444455556666')
    ).rejects.toThrow(
      'Cannot read "local-media:22d37362-1111-2222-3333-444455556666" on web'
    );

    expect(jest.getTimerCount()).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
    jest.useRealTimers();
  });

  it('leaves the query string out of the web error', async () => {
    await expect(loadBlobAsync('media/take.mp3?sig=secret')).rejects.toThrow(
      'Cannot read "media/take.mp3" on web'
    );
  });

  it('fetches data: urls on web', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(['abc'], { type: 'audio/wav' }),
    });
    global.fetch = fetchMock as typeof fetch;

    const blob = await loadBlobAsync('data:audio/wav;base64,YWJj');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(blob?.size).toBe(3);
  });

  it('still reads non-URL paths through ipc on desktop', async () => {
    const read = jest.fn().mockResolvedValue(new Uint8Array([1, 2, 3]));
    const win = window as unknown as { api?: unknown };
    const originalApi = win.api;
    win.api = { read };
    try {
      jest.resetModules();
      const { loadBlobAsync: desktopLoad } = await import('./loadBlob');

      const blob = await desktopLoad('file://C:/media/take%201.mp3');

      expect(read).toHaveBeenCalledWith('C:/media/take 1.mp3');
      expect(blob?.size).toBe(3);
      expect(blob?.type).toBe('audio/mpeg');
    } finally {
      win.api = originalApi;
    }
  });
});
