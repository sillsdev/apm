import { MainAPI } from '@model/main-api';
import { ptfMediaPath } from './dataPath';
const ipc = window?.api as MainAPI;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const textAttr = (attrs: Record<string, unknown>, key: string) => {
  const value = attrs[key];
  return typeof value === 'string' ? value : '';
};

/** The media/<file> → slugged name renames for one JSON:API mediafile document. */
export const mediaDocRenames = (doc: unknown) => {
  const rename: Record<string, string> = {};
  if (!isObject(doc)) return rename;
  // JSON:API data is one resource object or a list of them
  const data = Array.isArray(doc.data) ? doc.data : [doc.data];
  for (const rec of data) {
    if (!isObject(rec) || !isObject(rec.attributes)) continue;
    const audioUrl = textAttr(rec.attributes, 'audio-url');
    const local = ptfMediaPath(audioUrl, textAttr(rec.attributes, 's3file'));
    if (local !== audioUrl) rename[audioUrl] = local;
  }
  return rename;
};

/**
 * Plans share the local media folder and a PTF's media names may lack the plan
 * slug, so map each media entry to the name ptfMediaPath gives its record.
 */
export const ptfMediaRenames = async (zipPath: string) => {
  let rename: Record<string, string> = {};
  const zip = await ipc.zipStreamOpen(zipPath);
  try {
    const entries: unknown = JSON.parse(await ipc.zipStreamEntries(zip));
    const names = isObject(entries) ? Object.keys(entries) : [];
    for (const name of names.filter((n) =>
      /^data\/.*mediafiles\.json$/.test(n)
    )) {
      const text = new TextDecoder().decode(
        await ipc.zipStreamEntryData(zip, name)
      );
      rename = { ...rename, ...mediaDocRenames(JSON.parse(text)) };
    }
  } finally {
    await ipc.zipStreamClose(zip);
  }
  return rename;
};

/** Extract a PTF, giving its media files their plan slug; returns the renames. */
export const extractPtf = async (zipPath: string, folder: string) => {
  const rename = await ptfMediaRenames(zipPath);
  await ipc?.zipStreamExtract(zipPath, folder, rename);
  return rename;
};
