const inFlight = new Map<string, Promise<unknown>>();

/** A caller that asks while a run for `key` is in flight joins it, so two
 *  players saving the same take download it once. */
export const runOncePerKey = <T>(
  key: string,
  run: () => Promise<T>
): Promise<T> => {
  const running = inFlight.get(key);
  // Safe: only this function stores under `key`, always the promise of `run`.
  if (running) return running as Promise<T>;
  const started = run().finally(() => inFlight.delete(key));
  inFlight.set(key, started);
  return started;
};
