import AdmZip from 'adm-zip';
import { generateUUID } from './generateUUID';

/**
 * The main-process side of the `zip*` IPC calls: open AdmZip archives kept by
 * handle until `zipClose`. Kept apart from `ipcMethods` (which only registers
 * the handlers) so the exact archive behaviour can run under the web Jest
 * suite and be compared with the web (jszip) backend (TT-7912).
 */
export function createZipStore() {
  const admZip = new Map<string, AdmZip>();
  const get = (zip: string): AdmZip => {
    const z = admZip.get(zip);
    if (!z) throw new Error(`zip ${zip} is not open`);
    return z;
  };
  return {
    zipOpen: (fullPath?: string): string => {
      const index = generateUUID();
      admZip.set(index, fullPath ? new AdmZip(fullPath) : new AdmZip());
      return index;
    },
    zipGetEntries: (zip: string): string =>
      JSON.stringify(get(zip).getEntries()),
    zipReadText: (zip: string, name: string): string =>
      get(zip).readAsText(name),
    zipAddFile: (
      zip: string,
      name: string,
      data: string,
      comment?: string
    ): boolean => {
      get(zip).addFile(name, Buffer.alloc(data.length, data), comment);
      return true;
    },
    zipAddJson: (
      zip: string,
      name: string,
      data: string,
      comment?: string
    ): boolean => {
      get(zip).addFile(name, Buffer.from(JSON.parse(data)), comment);
      return true;
    },
    zipAddZip: (
      zip: string,
      name: string,
      addZip: string,
      comment?: string
    ): boolean => {
      get(zip).addFile(name, get(addZip).toBuffer(), comment);
      return true;
    },
    zipAddLocal: (
      zip: string,
      full: string,
      folder?: string,
      base?: string
    ): boolean => {
      get(zip).addLocalFile(full, folder, base);
      return true;
    },
    zipToBuffer: (zip: string): Buffer => get(zip).toBuffer(),
    zipWrite: (zip: string, where: string): boolean => {
      get(zip).writeZip(where);
      return true;
    },
    zipExtract: (zip: string, folder: string, replace?: boolean): boolean => {
      get(zip).extractAllTo(folder, replace);
      return true;
    },
    zipClose: (zip: string): void => {
      admZip.delete(zip);
    },
  };
}
