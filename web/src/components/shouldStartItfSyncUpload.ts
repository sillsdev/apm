/** Same ArrayBuffer identity ⇒ already started (Strict Mode remount). */
export const shouldStartItfSyncUpload = (
  buffer: Buffer | undefined,
  lastStarted: Buffer | undefined
): buffer is Buffer => Boolean(buffer) && buffer !== lastStarted;

/** Mount action for ImportTab. 'skip' is the Strict Mode remount of an
 *  in-flight ITF sync: do not open the file picker. 'report' shows the change
 *  report of an import already done (TT-7913 web catch-up). */
export type ImportMountAction = 'sync' | 'skip' | 'choose' | 'pick' | 'report';

export function importMountAction({
  isElectron,
  hasSyncFile,
  syncBuffer,
  lastStarted,
  offerPtf,
  hasReport = false,
}: {
  isElectron: boolean;
  hasSyncFile: boolean;
  syncBuffer: Buffer | undefined;
  lastStarted: Buffer | undefined;
  offerPtf: boolean;
  hasReport?: boolean;
}): ImportMountAction {
  if (hasReport) return 'report';
  if (isElectron && hasSyncFile && syncBuffer) {
    return shouldStartItfSyncUpload(syncBuffer, lastStarted) ? 'sync' : 'skip';
  }
  return offerPtf ? 'choose' : 'pick';
}

/** True when an import's change report lists at least one change. */
export function hasChangeReport(report: string | undefined): boolean {
  if (!report) return false;
  try {
    const parsed: unknown = JSON.parse(report);
    return Array.isArray(parsed) && parsed.length > 0;
  } catch {
    return false;
  }
}
