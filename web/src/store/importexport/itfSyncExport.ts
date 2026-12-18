import type Memory from '@orbit/memory';
import type IndexedDBSource from '@orbit/indexeddb';
import type { RecordIdentity } from '@orbit/records';
import type bugsnagClient from '../../auth/bugsnagClient';
import type { OfflineProject, Plan, VProject } from '../../model';
import { ExportType } from './types';
import { electronExport } from './electronExport';
import { desktopExportBackend } from './exportBackend';
import {
  clearNeedItfSync,
  clearNeedSnapshotItf,
} from '../../utils/needItfSync';
import logError, { Severity } from '../../utils/logErrorService';
import { infoMsg } from '../../utils/infoMsg';
import {
  offlineDeletesFor,
  type OfflineDelete,
} from '../../utils/offlineDeletes';

/** An ITF ready to send, and the records it carries. Desktop (after IPC) and
 *  web (jszip, TT-7912) both hand over a Uint8Array. */
export interface ItfSyncFile {
  buffer: Uint8Array;
  fileName: string;
  /** The records the ITF carries. */
  records: RecordIdentity[];
  /** Web: Upload Pending takes inside, marked Cloud-backed after import (Q9). */
  uploadPendingKeys?: string[];
  /**
   * TT-7913: ids of the queued tasks the ITF was built from; they leave the
   * remote queue once the import is confirmed. Left out by a snapshot export,
   * which carries whatever was queued when it ran.
   */
  taskIds?: string[];
  /** TT-7904: every queued task when a queue ITF was built. Tasks queued later
   * may name a record it creates, so they wait for the pull (B1). */
  queuedIds?: string[];
  /** TT-7904: desktop snapshot only. Offline-mode deletes it carries as
   * archived rows; forgotten once the import is confirmed. */
  offlineDeletes?: OfflineDelete[];
}

/** The startup sync (Sources → ImportTab) still hands a Buffer on. */
export type DesktopItfSyncFile = ItfSyncFile & { buffer: Buffer };

export interface ExportItfSyncArgs {
  memory: Memory;
  backup: IndexedDBSource | undefined;
  getOfflineProject: (plan: Plan | VProject | string) => OfflineProject;
  errorReporter: typeof bugsnagClient;
}

/**
 * Packs the offline changes of every offline project into one ITF (desktop
 * only). Shared by the online start (Sources.tsx) and the reconnect path
 * (TT-7911). Returns nothing, and clears needItfSync, when nothing changed, so
 * an empty export is not retried. A failed export is reported and rethrown;
 * the flag stays set so the next start or reconnect tries again.
 */
export async function exportItfSync({
  memory,
  backup,
  getOfflineProject,
  errorReporter,
}: ExportItfSyncArgs): Promise<DesktopItfSyncFile | undefined> {
  try {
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
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      // TT-7904: only this snapshot ITF carries the offline-mode deletes.
      { ...desktopExportBackend(), offlineDeletes: offlineDeletesFor }
    );
    if (!fr || fr.changes <= 0) {
      // Nothing to send — don't keep retrying an empty export.
      clearNeedItfSync();
      clearNeedSnapshotItf();
      return undefined;
    }
    if (!fr.buffer) throw new Error('ITFSYNC export returned no data');
    return {
      buffer: fr.buffer,
      fileName: fr.message,
      records: fr.records ?? [],
      ...(fr.deletes && { offlineDeletes: fr.deletes }),
    };
  } catch (err: unknown) {
    const error = err instanceof Error ? err : new Error(String(err));
    logError(
      Severity.error,
      errorReporter,
      infoMsg(error, 'ITFSYNC export failed: ')
    );
    throw error;
  }
}
