import type JSONAPISource from '@orbit/jsonapi';

type RequestQueue = JSONAPISource['requestQueue'];

/** TT-7904: true once the queue's replay has sent every task, false if a task
 *  fails and stays queued (offline-sync-rules C1, C3: a desktop start sends a
 *  due snapshot ITF, which holds the same edits, only after them). Never
 *  rejects. */
export const replayQueueToEmpty = async (
  queue: RequestQueue | undefined
): Promise<boolean> => {
  if (!queue) return true;
  // Tasks are counted once the persisted queue is read.
  await queue.reified;
  if (queue.empty) return true;
  if (queue.error) return false;
  return new Promise((resolve) => {
    const done = (emptied: boolean) => () => {
      queue.off('complete', onComplete);
      queue.off('fail', onFail);
      resolve(emptied);
    };
    const onComplete = done(true);
    const onFail = done(false);
    queue.on('complete', onComplete);
    queue.on('fail', onFail);
  });
};
