import { dataPath, inMediaFolder, PathType } from './dataPath';
import path from 'path-browserify';
import { MainAPI } from '@model/main-api';
const ipc = window?.api as MainAPI;

export interface TryDownloadResult {
  ok: boolean;
  path: string;
}

/** Download url into the media folder, named from localName when given, else from url. */
export const tryDownload = async (
  url: string,
  localName?: string
): Promise<TryDownloadResult> => {
  const local = { localname: '' };
  await dataPath(localName || url, PathType.MEDIA, local);
  // the name comes from data: never write outside the media folder
  if (!inMediaFolder(local.localname)) return { ok: false, path: url };

  // dataPath can return the local name for a file that is not there yet
  if (!(await ipc?.exists(local.localname))) {
    try {
      ipc?.createFolder(path.dirname(local.localname));
      console.log('downloading', local.localname, url);
      const err = await ipc?.downloadFile(url, local.localname);
      if (err) {
        console.log('error', err);
        return { ok: false, path: url };
      }
      if (await ipc?.exists(local.localname)) {
        return { ok: true, path: local.localname };
      }
      return { ok: false, path: url };
    } catch {
      return { ok: false, path: url };
    }
  }
  return { ok: true, path: local.localname };
};
