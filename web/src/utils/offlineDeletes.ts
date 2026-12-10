import { LocalKey } from './localUserKey';

/**
 * TT-7904: a server row deleted in desktop offline mode. That session has no
 * remote queue, and the snapshot ITF only reads records that still exist, so
 * a hard delete (`removeRecord`) would never reach the server. The snapshot
 * ITF sends each of these as an `archived: true` row (electronExport).
 *
 * Kept in localStorage, like the `needSnapshotItf` flag it goes with, so it
 * survives a restart. Not per user: the snapshot ITF exports every offline
 * project on the device, whoever goes online next, so the list is keyed by
 * project instead.
 */
export interface OfflineDelete {
  /** Local id of the project the record belonged to. */
  project: string;
  /** Orbit record type, e.g. 'section'. */
  type: string;
  /** The server's id for the row. */
  remoteId: string;
}

const isOfflineDelete = (v: unknown): v is OfflineDelete => {
  if (typeof v !== 'object' || v === null) return false;
  const d = v as Record<string, unknown>;
  return (
    typeof d.project === 'string' &&
    typeof d.type === 'string' &&
    typeof d.remoteId === 'string'
  );
};

const sameRow = (a: OfflineDelete, b: OfflineDelete) =>
  a.type === b.type && a.remoteId === b.remoteId;

const save = (list: OfflineDelete[]) => {
  if (list.length === 0) localStorage.removeItem(LocalKey.offlineDeletes);
  else localStorage.setItem(LocalKey.offlineDeletes, JSON.stringify(list));
};

/** Every recorded delete; a stored value of the wrong shape reads as none. */
export const listOfflineDeletes = (): OfflineDelete[] => {
  const raw = localStorage.getItem(LocalKey.offlineDeletes);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isOfflineDelete) : [];
  } catch {
    return [];
  }
};

/** The recorded deletes of one project (local id). */
export const offlineDeletesFor = (project: string): OfflineDelete[] =>
  listOfflineDeletes().filter((d) => d.project === project);

/** Records a deleted server row, once. */
export const recordOfflineDelete = (row: OfflineDelete) => {
  const list = listOfflineDeletes();
  if (list.some((d) => sameRow(d, row))) return;
  save([
    ...list,
    { project: row.project, type: row.type, remoteId: row.remoteId },
  ]);
};

/**
 * After the server confirms a snapshot ITF: forgets the deletes it carried.
 * Deletes recorded after it was built stay for the next one.
 */
export const forgetOfflineDeletes = (sent: OfflineDelete[] | undefined) => {
  if (!sent?.length) return;
  save(listOfflineDeletes().filter((d) => !sent.some((s) => sameRow(d, s))));
};
