import path from 'path-browserify';
import parse from 'url-parse';
import { isElectron, API_CONFIG } from '../../api-variable';
import { MainAPI } from '@model/main-api';
const ipc = window?.api as MainAPI;
const { offlineData } = API_CONFIG;

export enum PathType {
  AVATARS = 'avatars',
  LOGOS = 'logos',
  FONTS = 'fonts',
  MEDIA = 'media',
  ZIP = 'zip',
  BURRITO = 'burrito',
  REFERENCE_TEXT = 'referencetext',
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whether a name ends with _<slug> (_l<slug> offline), followed only by .verNN or __<id>. */
const hasPlanSlug = (fileName: string, slug: string) =>
  new RegExp(`_l?${escapeRegExp(slug)}(\\.ver\\d+|__[^_.]+)*$`).test(
    path.basename(fileName, path.extname(fileName))
  );

/** Add _<slug> before the extension unless the name already has the slug. */
export const addPlanSlug = (fileName: string, slug?: string) => {
  if (!slug || hasPlanSlug(fileName, slug)) return fileName;
  const ext = path.extname(fileName);
  return `${fileName.slice(0, fileName.length - ext.length)}_${slug}${ext}`;
};

/**
 * The local path for a PTF's media/<file>: a PTF gives s3file as
 * <org slug>/<plan slug>/<file>, so add that plan slug to the file name.
 */
export const ptfMediaPath = (audioUrl: string, s3file?: string) => {
  const folders = (s3file ?? '').split('/');
  return audioUrl.startsWith(`${PathType.MEDIA}/`) && folders.length >= 3
    ? addPlanSlug(audioUrl, folders[folders.length - 2])
    : audioUrl;
};

// S3 keys are <org slug>/<plan slug>/<file>: the folder above the file is the plan slug.
const s3PlanSlug = (url: string) => {
  if (!url.includes('amazonaws')) return undefined;
  const folders = (parse(url).pathname ?? '').split('/').filter(Boolean);
  return folders.length >= 3
    ? decodeURIComponent(folders[folders.length - 2] as string)
    : undefined;
};

// Older uploads have no plan slug in their names, and every plan shares the local
// media folder, so add the slug to keep one plan's file from being used for another's.
const localMediaName = (url: string, fileName: string) =>
  addPlanSlug(decodeURIComponent(fileName), s3PlanSlug(url));

/**
 * Whether a local name is inside the media folder (or a subfolder from a
 * decoded %2F). An encoded .. or \ can decode past it, so check before writing
 * or deleting. "\" is made "/" first because Windows will treat it as one.
 */
export const inMediaFolder = (localName: string) => {
  const homeDir = localStorage.getItem('home') ?? '';
  // without a home dir the folder would be relative: never match
  if (!homeDir || !localName) return false;
  const canon = (p: string) => path.normalize(p.replace(/\\/g, '/'));
  const mediaRoot =
    canon(path.join(homeDir, offlineData, PathType.MEDIA)) + '/';
  return canon(localName).startsWith(mediaRoot);
};

export const dataPath = async (
  relPath: string = '',
  type?: PathType,
  local_out?: { localname: string }
): Promise<string> => {
  const homeDir = localStorage.getItem('home') ?? '';
  if (isElectron && offlineData) {
    let localName = '';
    switch (type) {
      case PathType.AVATARS:
      case PathType.LOGOS:
      case PathType.FONTS:
      case PathType.BURRITO: {
        // relPath from myName() is already burrito/<bibleId>/<part>/…; do not use basename
        const tail = local_out?.localname || relPath || '';
        localName = path.join(homeDir, offlineData, tail);
        break;
      }
      case PathType.REFERENCE_TEXT:
        // relPath is {translation}/{BOOK}/{chapter}.simple.json
        localName = path.join(homeDir, offlineData, type, relPath);
        break;
      case PathType.MEDIA: {
        const parsedUrl = parse(relPath);
        const fileName = relPath?.startsWith('http')
          ? parsedUrl.pathname
            ? parsedUrl.pathname.split('?')[0]?.split('/').pop() || ''
            : ''
          : path.basename(relPath || '');
        localName = path.join(
          homeDir,
          offlineData,
          type,
          localMediaName(relPath, fileName)
        );
        break;
      }
      default:
      case PathType.ZIP:
        localName = path.join(
          homeDir,
          offlineData,
          local_out?.localname || path.basename(relPath || '')
        );
        break;
    }
    if (local_out) local_out.localname = localName;
    if (await ipc?.exists(localName)) return localName;
    //s3 paths look like https://sil-transcriber-userfiles-dev.s3.amazonaws.com/noorg/B14___01_2Thess______ENGESVN2DA.mp3?AWSAccessKeyId=xxx
    if (type === PathType.MEDIA && relPath?.includes('s3.amazonaws')) {
      // This logic handles names with slashes. Sholdn't nappen again
      const fileName =
        parse(relPath).pathname?.split('?')[0]?.split('/').pop() || '';
      localName = path.join(
        homeDir,
        offlineData,
        type,
        localMediaName(relPath, fileName)
      );
      if (local_out) local_out.localname = localName;
      if (await ipc?.exists(localName)) return localName;
    }
  }
  return relPath?.startsWith('http')
    ? relPath
    : offlineData
      ? path.join(homeDir, offlineData, relPath || '')
      : '';
};

export default dataPath;
