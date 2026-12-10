import path from 'path-browserify';
import type { MainAPI } from '@model/main-api';
import type { MediaFileD } from '../../model';
import { dataPath, PathType } from '../../utils/dataPath';
import type { ItfZipApi } from './webZip';
import type { OfflineDelete } from '../../utils/offlineDeletes';

/** Where a mediafile's audio is read from, and its file name in the zip. */
export interface MediaSource {
  /** Passed to `exists` and `zipAddLocal`; '' when there is none. */
  local: string;
  name: string;
}

/**
 * What electronExport needs from the platform (TT-7912): the zip calls and
 * where local files come from. Desktop uses Electron IPC and the media
 * folder; web uses jszip and the Local Media Blob store (webItfSync.ts).
 */
export interface ExportBackend {
  zip: ItfZipApi;
  /** True when `local` can be added with `zip.zipAddLocal`. */
  exists: (local: string) => Promise<boolean>;
  mediaSource: (mf: MediaFileD) => Promise<MediaSource>;
  /**
   * ITFSYNC candidates. Desktop: Offline Available projects. Web: every
   * project on the server; a project with no changed records still adds no
   * ITF (Q10), so only projects with local changes end up in the zip.
   */
  syncAllProjects: boolean;
  /**
   * TT-7904: server rows of a project (local id) deleted in desktop offline
   * mode, written as `archived: true` rows. Only the desktop snapshot ITF
   * (exportItfSync) sets it: a backup or a manual export must not carry
   * them, and on web the queue-built ITF already sends removes.
   */
  offlineDeletes?: (project: string) => OfflineDelete[];
}

/**
 * The preload bridge, read at call time (Jest's node environment has no
 * `window`). Undefined on web.
 */
export const desktopApi = (): MainAPI | undefined =>
  typeof window === 'undefined'
    ? undefined
    : // Safe: electron/preload exposes MainAPI as window.api; web leaves it unset.
      (window.api as MainAPI | undefined);

/** Desktop: Electron's zip IPC and files in the offline data folder. */
export const desktopExportBackend = (): ExportBackend => {
  const api = desktopApi();
  if (!api) throw new Error('desktop export needs the Electron API');
  return {
    zip: api,
    exists: (local) => api.exists(local),
    mediaSource: async (mf) => {
      const local = await dataPath(mf.attributes.audioUrl, PathType.MEDIA);
      return { local, name: path.basename(local) };
    },
    syncAllProjects: false,
  };
};
