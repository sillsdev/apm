import { MainAPI } from '@model/main-api';
import { ptfMediaPath } from './dataPath';
const ipc = window?.api as MainAPI;

/** A PTF mediafile record (by its id in the archive) and its renamed media path. */
export interface MediaRename {
  id: string;
  from: string;
  to: string;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const text = (obj: Record<string, unknown>, key: string) => {
  const value = obj[key];
  return typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : '';
};

export const isMediaDocName = (name: string) => /mediafiles\.json$/.test(name);

/** The media/<file> → slugged path renames for one JSON:API mediafile document. */
export const mediaDocRenames = (doc: unknown): MediaRename[] => {
  if (!isObject(doc)) return [];
  // JSON:API data is one resource object or a list of them
  const data = Array.isArray(doc.data) ? doc.data : [doc.data];
  return data.flatMap((rec) => {
    if (!isObject(rec) || !isObject(rec.attributes)) return [];
    const from = text(rec.attributes, 'audio-url');
    const to = ptfMediaPath(from, text(rec.attributes, 's3file'));
    // a desktop export keeps the server id in keys
    const id =
      (isObject(rec.keys) && text(rec.keys, 'remoteId')) || text(rec, 'id');
    return to !== from && id ? [{ id, from, to }] : [];
  });
};

/**
 * Plans share the local media folder and a PTF's media names may lack the plan
 * slug, so give each media entry the path ptfMediaPath gives its record.
 */
export const ptfMediaRenames = async (zipPath: string) => {
  const renames: MediaRename[] = [];
  let names: string[] = [];
  const zip = await ipc.zipStreamOpen(zipPath);
  try {
    const entries: unknown = JSON.parse(await ipc.zipStreamEntries(zip));
    names = isObject(entries) ? Object.keys(entries) : [];
    for (const name of names.filter(
      (n) => n.startsWith('data/') && isMediaDocName(n)
    )) {
      const json = new TextDecoder().decode(
        await ipc.zipStreamEntryData(zip, name)
      );
      renames.push(...mediaDocRenames(JSON.parse(json)));
    }
  } finally {
    await ipc.zipStreamClose(zip);
  }
  // a record may be listed without its file: only rename files in the zip.
  // Records sharing a file but naming it differently keep its name.
  const to = new Map<string, Set<string>>();
  renames.forEach((r) =>
    to.set(r.from, (to.get(r.from) ?? new Set()).add(r.to))
  );
  return renames.filter(
    (r) => names.includes(r.from) && to.get(r.from)?.size === 1
  );
};

/** Extract a PTF, giving its media files their plan slug; returns the renames. */
export const extractPtf = async (zipPath: string, folder: string) => {
  const renames = await ptfMediaRenames(zipPath);
  await ipc?.zipStreamExtract(
    zipPath,
    folder,
    Object.fromEntries(renames.map((r) => [r.from, r.to]))
  );
  return renames;
};
