/**
 * One cached IndexedDB connection for a database the app owns apart from
 * Orbit's (the Local Media Blob store, ITF multipart progress, the kept
 * catch-up ITF), so each keeps its own schema.
 *
 * Transactions resolve only after the transaction's `complete` event: a
 * request succeeding does not mean the data is committed.
 */

export interface IdbStore {
  /**
   * Runs `work` in one transaction and resolves with its value only after the
   * transaction commits.
   */
  transaction: <T>(
    storeName: string,
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore) => Promise<T>,
    durability?: IDBTransactionDurability
  ) => Promise<T>;
  /** Closes the cached connection (tests, and before deleting the database). */
  close: () => Promise<void>;
}

/** Resolves with a request's result once it succeeds. */
export const requestResult = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/** Resolves once the transaction commits, not when its request succeeds. */
const committed = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'));
  });

export const idbStore = (
  name: string,
  version: number,
  upgrade: (db: IDBDatabase) => void
): IdbStore => {
  let dbPromise: Promise<IDBDatabase> | undefined;

  const open = (): Promise<IDBDatabase> => {
    if (dbPromise === undefined) {
      dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(name, version);
        request.onupgradeneeded = () => upgrade(request.result);
        request.onsuccess = () => {
          const db = request.result;
          // Another tab upgrading the schema needs this connection closed.
          db.onversionchange = () => {
            db.close();
            dbPromise = undefined;
          };
          resolve(db);
        };
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error(`${name} open blocked`));
      });
      // A failed open must not poison every later call.
      dbPromise.catch(() => {
        dbPromise = undefined;
      });
    }
    return dbPromise;
  };

  const close = async (): Promise<void> => {
    const pending = dbPromise;
    dbPromise = undefined;
    if (!pending) return;
    try {
      (await pending).close();
    } catch {
      // Open already failed; there is no connection to close.
    }
  };

  const transaction = async <T>(
    storeName: string,
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore) => Promise<T>,
    durability: IDBTransactionDurability = 'default'
  ): Promise<T> => {
    const db = await open();
    const tx = db.transaction(storeName, mode, { durability });
    const done = committed(tx);
    let result: T;
    try {
      result = await work(tx.objectStore(storeName));
    } catch (err) {
      // Abort throws if the transaction already finished; either way the
      // original error is the one to report.
      try {
        tx.abort();
      } catch {
        /* already finished */
      }
      // The abort rejection of `done` is expected; `err` is the cause.
      done.catch(() => undefined);
      throw err;
    }
    await done;
    return result;
  };

  return { transaction, close };
};
