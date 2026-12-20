/**
 * @jest-environment node
 */
import 'fake-indexeddb/auto';
import { idbStore, requestResult } from './idbStore';

const DB = 'idbStoreTest';
const STORE = 'rows';

const createRows = (db: IDBDatabase) => {
  db.createObjectStore(STORE);
};

/** Version 2: the store already exists from version 1. */
const upgradeRows = (db: IDBDatabase) => {
  if (!db.objectStoreNames.contains(STORE)) createRows(db);
};

const deleteDb = () =>
  new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });

/** Opens `DB` as another tab would; rejects if that open is blocked. */
const openElsewhere = (version: number) =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, version);
    req.onupgradeneeded = () => upgradeRows(req.result);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('blocked'));
  });

let store = idbStore(DB, 1, createRows);

beforeEach(() => {
  store = idbStore(DB, 1, createRows);
});

afterEach(async () => {
  await store.close();
  await deleteDb();
});

describe('idbStore', () => {
  it('resolves with the work value once the write is committed', async () => {
    const result = await store.transaction(STORE, 'readwrite', async (s) => {
      await requestResult(s.put('one', 'k'));
      return 'done';
    });

    expect(result).toBe('done');
    await expect(
      store.transaction(STORE, 'readonly', (s) => requestResult(s.get('k')))
    ).resolves.toBe('one');
  });

  it('rolls back the write and rejects with the cause when work fails', async () => {
    const cause = new Error('bad row');

    await expect(
      store.transaction(STORE, 'readwrite', async (s) => {
        await requestResult(s.put('half', 'k'));
        throw cause;
      })
    ).rejects.toBe(cause);
    await expect(
      store.transaction(STORE, 'readonly', (s) => requestResult(s.get('k')))
    ).resolves.toBeUndefined();
  });

  it('lets another tab upgrade the schema by closing its connection', async () => {
    await store.transaction(STORE, 'readonly', (s) => requestResult(s.count()));

    const other = await openElsewhere(2);

    expect(other.version).toBe(2);
    other.close();
  });

  it('rejects an open another tab blocks, then opens once that tab lets go', async () => {
    const holder = await openElsewhere(1);
    holder.onversionchange = null; // a tab that ignores the upgrade request
    const upgraded = idbStore(DB, 2, upgradeRows);
    const count = () =>
      upgraded.transaction(STORE, 'readonly', (s) => requestResult(s.count()));

    try {
      await expect(count()).rejects.toThrow(`${DB} open blocked`);
      holder.close();
      await expect(count()).resolves.toBe(0);
    } finally {
      holder.close();
      await upgraded.close();
    }
  });

  it('closes quietly when the pending open then fails', async () => {
    const holder = await openElsewhere(1);
    holder.onversionchange = null;
    const upgraded = idbStore(DB, 2, upgradeRows);

    try {
      const opening = upgraded.transaction(STORE, 'readonly', (s) =>
        requestResult(s.count())
      );
      const closing = upgraded.close();

      await expect(opening).rejects.toThrow('open blocked');
      await expect(closing).resolves.toBeUndefined();
    } finally {
      holder.close();
      await upgraded.close();
    }
  });
});
