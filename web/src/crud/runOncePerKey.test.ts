import { runOncePerKey } from './runOncePerKey';

const deferred = () => {
  let resolve: (value: string) => void = () => {};
  let reject: (reason: unknown) => void = () => {};
  const promise = new Promise<string>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe('runOncePerKey', () => {
  it('joins a run already in flight for the same key', async () => {
    const first = deferred();
    const run = jest.fn(() => first.promise);

    const a = runOncePerKey('mf-1', run);
    const b = runOncePerKey('mf-1', run);
    first.resolve('done');

    await expect(a).resolves.toBe('done');
    await expect(b).resolves.toBe('done');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('runs separately for different keys', async () => {
    const run = jest.fn(async () => 'ok');

    await Promise.all([runOncePerKey('mf-1', run), runOncePerKey('mf-2', run)]);

    expect(run).toHaveBeenCalledTimes(2);
  });

  it('runs again once the earlier run has settled', async () => {
    const run = jest.fn(async () => 'ok');

    await runOncePerKey('mf-1', run);
    await runOncePerKey('mf-1', run);

    expect(run).toHaveBeenCalledTimes(2);
  });

  it('lets a later run start after a failed one', async () => {
    const failing = jest.fn(async () => {
      throw new Error('network');
    });
    const ok = jest.fn(async () => 'ok');

    await expect(runOncePerKey('mf-1', failing)).rejects.toThrow('network');
    await expect(runOncePerKey('mf-1', ok)).resolves.toBe('ok');
    expect(ok).toHaveBeenCalledTimes(1);
  });

  it('runs for an empty key like any other key', async () => {
    const run = jest.fn(async () => 'ok');

    await expect(runOncePerKey('', run)).resolves.toBe('ok');
  });
});
