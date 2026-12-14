/** A replacement as the client works with it, with its audio loaded. */
export interface Replacement {
  id: string;
  title: string;
  note: string;
  name: string;
  selection: { start: number; end: number };
  audio: Blob;
  versionId: string | null;
}
