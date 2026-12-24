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

/** A web ITF ready to send (TT-7912): TT-7911's `ItfSyncFile` shape (desktop
 * `buffer` is a Uint8Array after IPC too), plus its Upload Pending blobs. */
export interface WebItfSyncFile {
  buffer: Uint8Array;
  fileName: string;
  /** Every record the ITF carries; queued edits to them must not be replayed. */
  records: RecordIdentity[];
  /** Local Media Blob keys of the Upload Pending takes inside. Mark them
   * Cloud-backed only after the server confirms the import (Q9). */
  uploadPendingKeys: string[];
}

export interface ExportWebItfSyncArgs {
  memory: Memory;
  backup: IndexedDBSource | undefined;
  getOfflineProject: (plan: Plan | VProject | string) => OfflineProject;
  /** Cut-off and conflict date. The default, snapshotDate, is the first load
   * on web, so pass the last data-changes time (`LocalKey.time`). */
  since?: DateTime;
}

/** Web export backend (jszip, Local Media Blobs). Only local-only takes carry
 * audio: the server already holds every other mediafile's. */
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

/** ITFSYNC zip via the desktop export code: only projects with local changes
 * (Q10), with Upload Pending audio (Q9). Leaves blobs unchanged; undefined
 * when nothing changed; rejects for the caller to report. */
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
