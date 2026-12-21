import JSZip from 'jszip';
import path from 'path-browserify';
import type { MainAPI } from '@model/main-api';

/** The Electron zip calls electronExport makes (TT-7912). */
export type ItfZipApi = Pick<
  MainAPI,
  | 'zipOpen'
  | 'zipAddFile'
  | 'zipAddJson'
  | 'zipAddZip'
  | 'zipAddLocal'
  | 'zipToBuffer'
  | 'zipWrite'
  | 'zipClose'
>;

/** Returns the bytes `zipAddLocal` adds for `full` (a file path on desktop). */
export type ReadLocal = (full: string) => Promise<Uint8Array>;

interface Entry {
  data: Uint8Array;
  comment: string;
}

const encoder = new TextEncoder();

/** adm-zip's `zipnamefix`: forward slashes, no leading slash, no `..`. */
const entryName = (name: string) =>
  path.posix.join('.', path.posix.normalize('/' + name.split('\\').join('/')));

/** adm-zip's addLocalFile name: folder + (base, else the file's own name). */
const localEntryName = (full: string, folder?: string, base?: string) => {
  const dir = folder ? entryName(folder) + '/' : '';
  return entryName(dir + (base || full.split(/[\\/]/).pop() || ''));
};

// The server imports `data/` files in adm-zip's order (lowercased name, so
// A_users before D_projects); jszip keeps insertion order, so sort to match.
const byAdmZipOrder = (a: string, b: string) =>
  a.toLowerCase().localeCompare(b.toLowerCase());

/** jszip twin of electron/main/zipStore.ts, so web makes an identical ITF.
 *  No filesystem: `zipAddLocal` reads `readLocal`, `zipOpen` rejects, and
 *  `zipWrite` resolves false (use `zipToBuffer`). Entries stay in memory. */
export function createWebZip(readLocal: ReadLocal): ItfZipApi {
  const zips = new Map<string, Map<string, Entry>>();
  let next = 0;

  const get = (zip: string) => {
    const entries = zips.get(zip);
    if (!entries) throw new Error(`zip ${zip} is not open`);
    return entries;
  };
  const put = (zip: string, name: string, data: Uint8Array, comment = '') => {
    get(zip).set(entryName(name), { data, comment });
    return true;
  };
  const toBuffer = async (zip: string): Promise<Uint8Array> => {
    const entries = get(zip);
    const out = new JSZip();
    for (const name of [...entries.keys()].sort(byAdmZipOrder)) {
      // Safe: the name came from this map's own keys.
      const { data, comment } = entries.get(name) as Entry;
      out.file(name, data, {
        binary: true,
        comment,
        createFolders: false,
        compression: data.length ? 'DEFLATE' : 'STORE',
      });
    }
    return out.generateAsync({ type: 'uint8array' });
  };

  return {
    zipOpen: async (fullPath) => {
      if (fullPath) throw new Error('web cannot open a zip file from a path');
      next += 1;
      const zip = `webzip-${next}`;
      zips.set(zip, new Map());
      return zip;
    },
    // Electron fills a buffer of data.length with the string's UTF-8 bytes,
    // which is the same for the ASCII markers ITF writes here.
    zipAddFile: async (zip, name, data, comment) =>
      put(zip, name, encoder.encode(data), comment),
    zipAddJson: async (zip, name, data, comment) => {
      const text: unknown = JSON.parse(data);
      if (typeof text !== 'string')
        throw new Error(`zipAddJson ${name}: data is not a JSON string`);
      return put(zip, name, encoder.encode(text), comment);
    },
    zipAddZip: async (zip, name, addZip, comment) => {
      get(zip);
      return put(zip, name, await toBuffer(addZip), comment);
    },
    zipAddLocal: async (zip, full, folder, base) => {
      get(zip);
      return put(
        zip,
        localEntryName(full, folder, base),
        await readLocal(full)
      );
    },
    zipToBuffer: async (zip) => toBuffer(zip),
    zipWrite: async (zip) => {
      get(zip);
      return false;
    },
    zipClose: async (zip) => {
      zips.delete(zip);
    },
  };
}
