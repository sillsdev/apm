import { MainAPI } from '@model/main-api';
import { ptfMediaPath } from './dataPath';
const ipc = window?.api as MainAPI;

interface PtfMediaDoc {
  data?: {
    attributes?: { 'audio-url'?: string | null; s3file?: string | null };
  }[];
}

/**
 * Plans share the local media folder and a PTF's media names may lack the plan
 * slug, so map each media entry to the name ptfMediaPath gives its record.
 */
export const ptfMediaRenames = async (zipPath: string) => {
  const rename: Record<string, string> = {};
  const zip = await ipc.zipStreamOpen(zipPath);
  try {
    const names = Object.keys(JSON.parse(await ipc.zipStreamEntries(zip)));
    for (const name of names.filter((n) =>
      /^data\/.*mediafiles\.json$/.test(n)
    )) {
      const text = new TextDecoder().decode(
        await ipc.zipStreamEntryData(zip, name)
      );
      for (const rec of (JSON.parse(text) as PtfMediaDoc).data ?? []) {
        const audioUrl = rec.attributes?.['audio-url'] ?? '';
        const local = ptfMediaPath(audioUrl, rec.attributes?.s3file ?? '');
        if (local !== audioUrl) rename[audioUrl] = local;
      }
    }
  } finally {
    await ipc.zipStreamClose(zip);
  }
  return rename;
};

/** Extract a PTF, giving its media files their plan slug. */
export const extractPtf = async (zipPath: string, folder: string) =>
  ipc?.zipStreamExtract(zipPath, folder, await ptfMediaRenames(zipPath));
