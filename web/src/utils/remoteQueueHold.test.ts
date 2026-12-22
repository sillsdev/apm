import type { Task } from '@orbit/core';
import { TaskQueue } from '@orbit/core';
import { replayQueueToEmpty } from './remoteQueueHold';

const update = (
  id: string,
  operations: Array<Record<string, unknown>>
): Task => ({ type: 'update', data: { id, operations } });

describe('replayQueueToEmpty (TT-7904)', () => {
  // A desktop start sends a due snapshot ITF only after the queued edits it
  // also holds have gone per item (offline-sync-rules C1, C3).
  const settle = () => new Promise((r) => setTimeout(r, 10));
  const ignore = () => undefined;
  const sendingQueue = () => {
    const calls: Array<{
      resolve: (v?: unknown) => void;
      reject: (e: Error) => void;
    }> = [];
    const queue = new TaskQueue({
      perform: () =>
        new Promise((resolve, reject) => {
          calls.push({ resolve, reject });
        }),
    });
    return { queue, calls };
  };

  it('is true at once for an empty or missing queue', async () => {
    await expect(
      replayQueueToEmpty(sendingQueue().queue as never)
    ).resolves.toBe(true);
    await expect(replayQueueToEmpty(undefined)).resolves.toBe(true);
  });

  it('waits until every task is sent', async () => {
    const { queue, calls } = sendingQueue();
    queue.push(update('t1', [])).catch(ignore);
    queue.push(update('t2', [])).catch(ignore);
    let done: boolean | undefined;
    void replayQueueToEmpty(queue as never).then((v) => {
      done = v;
    });
    await settle();
    calls[0].resolve();
    await settle();
    expect(done).toBeUndefined();
    calls[1].resolve();
    await settle();
    expect(done).toBe(true);
  });

  it('is false when a task fails and stays queued', async () => {
    const { queue, calls } = sendingQueue();
    queue.push(update('t1', [])).catch(ignore);
    queue.push(update('t2', [])).catch(ignore);
    const done = replayQueueToEmpty(queue as never);
    await settle();
    calls[0].reject(new Error('Failed to fetch'));
    await expect(done).resolves.toBe(false);
    expect(queue.length).toBe(2);
  });
});
