export type SheetSaveMode = 'local' | 'online';

export interface SheetSaveModeInput {
  /** The server answered the connectivity check. */
  online: boolean;
  offlineOnly: boolean;
  numChanges: number;
}

/**
 * How a plan sheet save is written. Offline, every change goes to the local
 * copy, and the remote queue (or the catch-up ITF) sends it later.
 */
export const sheetSaveMode = ({
  online,
  offlineOnly,
  numChanges,
}: SheetSaveModeInput): SheetSaveMode =>
  online && !offlineOnly && numChanges > 10 ? 'online' : 'local';
