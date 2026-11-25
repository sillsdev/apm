import type Memory from '@orbit/memory';
import type IndexedDBSource from '@orbit/indexeddb';
import type { RecordIdentity } from '@orbit/records';
import type { DateTime } from 'luxon';
import type { OfflineProject, Plan, VProject } from '../../model';
import { isLocalOnlyMediafile } from '../../crud/localOnlyMedia';
import { getLocalMediaBlob } from '../../utils/localMediaBlobStore';
import { localMediaIdFromPath } from '../../utils/localMediaPath';
import { electronExport } from './electronExport';
import type { ExportBackend } from './exportBackend';
import { ExportType } from './types';
import { createWebZip } from './webZip';

/**
 * A web ITF ready to send (TT-7912). Same shape as TT-7911's `ItfSyncFile`
 * (`buffer` is a Uint8Array, as the desktop one is at runtime after IPC),
 * plus the Upload Pending blobs whose audio it carries.
 */
export interface WebItfSyncFile {
  buffer: Uint8Array;
  fileName: string;
  /** Every record the ITF carries; queued edits to them must not be replayed. */
  records: RecordIdentity[];
  /**
   * Local Media Blob keys of the Upload Pending takes inside. Mark them
   * Cloud-backed only after the server confirms the import (Q9).
   */
  uploadPendingKeys: string[];
}

export interface ExportWebItfSyncArgs {
  memory: Memory;
  backup: IndexedDBSource | undefined;
  getOfflineProject: (plan: Plan | VProject | string) => OfflineProject;
  /**
   * Records changed after this go in the ITF, and the server reports
   * conflicts against it. Defaults to each project's snapshotDate, which on
   * web is the first load, so a caller should pass the last data-changes
   * time (`localUserKey(LocalKey.time)`).
   */
  since?: DateTime;
}

/**
 * Web export backend: jszip in memory, audio from the Local Media Blob store.
 * Only a take the server has never seen (a local-only mediafile, see
 * localOnlyMedia) needs its audio in the ITF; the server already holds the
 * audio of every other mediafile, so those are left out.
 */
export function createWebExportBackend(memory: Memory) {
  const uploadPendingKeys = new Set<string>();
  const blobFor = async (local: string) => {
    const key = localMediaIdFromPath(local);
    return key ? getLocalMediaBlob(key) : undefined;
  };
  const backend: ExportBackend = {
    zip: createWebZip(async (local) => {
      const row = await blobFor(local);
      if (!row) throw new Error(`no Local Media Blob for ${local}`);
      if (row.status === 'uploadPending') uploadPendingKeys.add(row.key);
      return new Uint8Array(await row.blob.arrayBuffer());
    }),
    exists: async (local) => Boolean(await blobFor(local)),
    mediaSource: async (mf) => ({
      local: isLocalOnlyMediafile(memory, mf.id) ? mf.attributes.audioUrl : '',
      // The server finds a new take's audio by its originalFile name.
      name: mf.attributes.originalFile,
    }),
    syncAllProjects: true,
  };
  return { backend, uploadPendingKeys: () => [...uploadPendingKeys] };
}

/**
 * Builds the ITFSYNC zip in the browser with the desktop export code
 * (electronExport), covering only projects with local changes (Q10) and
 * carrying Upload Pending takes with their audio (Q9). Changes nothing on
 * the blobs. Resolves undefined when nothing changed; rejects when a step
 * fails, for the caller to report.
 */
export async function exportWebItfSync({
  memory,
  backup,
  getOfflineProject,
  since,
}: ExportWebItfSyncArgs): Promise<WebItfSyncFile | undefined> {
  const { backend, uploadPendingKeys } = createWebExportBackend(memory);
  const fr = await electronExport(
    ExportType.ITFSYNC,
    undefined, //all artifact types
    memory,
    backup,
    0,
    0,
    '',
    '',
    getOfflineProject,
    since,
    undefined,
    undefined,
    undefined,
    undefined,
    backend
  );
  if (!fr || fr.changes <= 0) return undefined;
  if (!fr.buffer) throw new Error('ITFSYNC export returned no data');
  return {
    buffer: fr.buffer,
    fileName: fr.message,
    records: fr.records ?? [],
    uploadPendingKeys: uploadPendingKeys(),
  };
}
