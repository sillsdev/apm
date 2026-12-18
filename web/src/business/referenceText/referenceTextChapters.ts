import path from 'path-browserify';
import { API_CONFIG, isElectron } from '../../../api-variable';
import { MainAPI } from '../../model/main-api';
import { HelloAoSimpleChapterBody } from '../../model/helloAoChapter';
import { dataPath, PathType } from '../../utils/dataPath';
import { logError, Severity } from '../../utils/logErrorService';
import { chapterFile, ReferenceTextChapter } from './passageChapters';
import { parseChapter } from './passageText';

/** Chapter on our API, e.g. `{host}/api/hao/eng_abt/LUK/1`. */
export const helloAoChapterUrl = (id: string, book: string, chapter: number) =>
  `${API_CONFIG.host}/api/hao/${id}/${book}/${chapter}`;

// Read at call time so tests can stub window.api
const ipc = () => window?.api as MainAPI;

/** Settled and in-flight chapter requests, shared by every view of a passage. */
const chapterCache = new Map<string, Promise<HelloAoSimpleChapterBody>>();

/** Chapters fetched at once while saving for offline use. */
const SAVE_CONCURRENCY = 6;

/** Forgets cached chapters; for tests. */
export const clearChapterCache = () => chapterCache.clear();

/** The chapter's path in the offline data folder. */
export const localChapterPath = async (file: string) => {
  const out = { localname: '' };
  await dataPath(file, PathType.REFERENCE_TEXT, out);
  return out.localname;
};

const readLocalChapter = async (localPath: string) => {
  if (!(await ipc().exists(localPath))) return undefined;
  try {
    const text = await ipc().read(localPath, 'utf-8');
    return parseChapter(JSON.parse(text as string)); // utf-8 read gives a string
  } catch (err) {
    // A damaged file is fetched again and overwritten
    logError(Severity.info, undefined, err as Error);
    return undefined;
  }
};

const writeLocalChapter = async (localPath: string, json: unknown) => {
  try {
    await ipc().createFolder(path.dirname(localPath));
    await ipc().write(localPath, JSON.stringify(json));
  } catch (err) {
    // The text is still returned; it is fetched again next time
    logError(Severity.error, undefined, err as Error);
  }
};

/** `url` names the chapter in errors; a rejected request carries its HTTP `status`. */
const fetchChapter = async (url: string, token: string | null) => {
  // Offline mode has no login; the API serves chapters without one
  const response = await fetch(url, {
    headers: token ? { Authorization: 'Bearer ' + token } : {},
  });
  if (!response.ok)
    throw Object.assign(
      new Error(`HelloAO ${url}: ${response.status} ${response.statusText}`),
      { status: response.status }
    );
  const json: unknown = await response.json();
  const body = parseChapter(json);
  if (!body) throw new Error(`HelloAO ${url}: not a chapter`);
  return { json, body };
};

const loadChapter = async (file: string, url: string, token: string | null) => {
  if (!isElectron) return (await fetchChapter(url, token)).body;
  const localPath = await localChapterPath(file);
  const local = await readLocalChapter(localPath);
  if (local) return local;
  const { json, body } = await fetchChapter(url, token);
  await writeLocalChapter(localPath, json);
  return body;
};

/**
 * One chapter of a Reference Text from HelloAO, kept in memory and, on
 * desktop, in the offline data folder so it reads offline once fetched.
 */
export const getChapter = (
  id: string,
  book: string,
  chapter: number,
  token: string | null
) => {
  const file = chapterFile({ id, book, chapter });
  const cached = chapterCache.get(file);
  if (cached) return cached;
  const url = helloAoChapterUrl(id, book, chapter);
  const request = loadChapter(file, url, token).catch((err: unknown) => {
    chapterCache.delete(file); // let the next request retry
    throw err;
  });
  chapterCache.set(file, request);
  return request;
};

/** The chapters in order; rejects if any of them fails. */
export const getChapters = (
  id: string,
  book: string,
  chapters: number[],
  token: string | null
) => Promise.all(chapters.map((c) => getChapter(id, book, c, token)));

/**
 * Saves the chapters on this device, a few at a time, until all are tried or
 * `cancelled`. A chapter that fails is logged and left to load when online.
 */
export const saveChapters = async (
  chapters: ReferenceTextChapter[],
  token: string | null,
  onProgress: (tried: number) => void,
  cancelled: () => boolean
) => {
  let next = 0;
  let tried = 0;
  const worker = async () => {
    while (next < chapters.length && !cancelled()) {
      const { id, book, chapter } = chapters[next++];
      try {
        await getChapter(id, book, chapter, token);
      } catch (err) {
        logError(Severity.error, undefined, err as Error);
      }
      onProgress(++tried);
    }
  };
  await Promise.all(Array.from({ length: SAVE_CONCURRENCY }, worker));
};
