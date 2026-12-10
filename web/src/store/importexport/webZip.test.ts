/**
 * @jest-environment node
 */
// Node environment: the Electron side (adm-zip) needs Node's Buffer and fs.
import fs from 'fs';
import os from 'os';
import path from 'path';
import JSZip from 'jszip';
import { createZipStore } from '../../../../electron/main/zipStore';
import { createWebZip, type ItfZipApi } from './webZip';
import { describeZip } from '../../test-helpers/zipStructure';

/** The Electron zip calls as the renderer sees them (async over IPC). */
const electronZip = (): ItfZipApi => {
  const store = createZipStore();
  return {
    zipOpen: async (fullPath) => store.zipOpen(fullPath),
    zipAddFile: async (...a) => store.zipAddFile(...a),
    zipAddJson: async (...a) => store.zipAddJson(...a),
    zipAddZip: async (...a) => store.zipAddZip(...a),
    zipAddLocal: async (...a) => store.zipAddLocal(...a),
    zipToBuffer: async (zip) => new Uint8Array(store.zipToBuffer(zip)),
    zipWrite: async (zip, where) => store.zipWrite(zip, where),
    zipClose: async (zip) => store.zipClose(zip),
  };
};

let tmp: string;
let audioPath: string;
let fontPath: string;
const audio = Uint8Array.from([0, 1, 2, 250, 251, 252, 7, 7, 7, 7, 7]);
const font = Uint8Array.from([9, 8, 7]);

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tt7912-'));
  audioPath = path.join(tmp, 'take1.webm');
  fontPath = path.join(tmp, 'Charis.ttf');
  fs.writeFileSync(audioPath, audio);
  fs.writeFileSync(fontPath, font);
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** The web backend reads the same bytes the Electron one reads from disk. */
const webZip = () =>
  createWebZip(async (full) => new Uint8Array(fs.readFileSync(full)));

/** One ITFSYNC-shaped build: a nested project ITF inside a backup zip. */
const build = async (api: ItfZipApi): Promise<Uint8Array> => {
  const outer = await api.zipOpen();
  const inner = await api.zipOpen();
  await api.zipAddFile(inner, 'SILTranscriber', '2024-01-02T03:04:05.000Z');
  await api.zipAddFile(inner, 'Version', '7', 'IndexedDB Version');
  await api.zipAddFile(inner, 'Offline', '', 'Present if Offline project');
  // Added out of name order: the import reads data/ files in name order.
  await api.zipAddJson(
    inner,
    'data/J_comments.json',
    JSON.stringify('{"data":[{"id":"c1","attributes":{"text":"héllo"}}]}'),
    'comments'
  );
  await api.zipAddJson(
    inner,
    'data/A_users.json',
    JSON.stringify('{"data":[]}'),
    'users'
  );
  await api.zipAddLocal(inner, audioPath, 'media', 'take 1.webm');
  await api.zipAddLocal(inner, fontPath, 'fonts');
  await api.zipAddLocal(inner, audioPath, 'media\\sub/', 'x.webm');
  // Same name again replaces the entry.
  await api.zipAddFile(inner, 'Version', '8', 'IndexedDB Version');
  await api.zipAddZip(outer, 'apm1_2_Proj_.itf', inner, 'Proj');
  await api.zipAddFile(outer, 'SILTranscriberOffline', '2024-01-02', 'Check');
  const buf = await api.zipToBuffer(outer);
  await api.zipClose(inner);
  await api.zipClose(outer);
  return buf;
};

describe('createWebZip (TT-7912)', () => {
  it('builds the same zip structure as the Electron (adm-zip) handlers', async () => {
    const desktop = await describeZip(await build(electronZip()));
    const web = await describeZip(await build(webZip()));
    expect(web).toEqual(desktop);
    // Guard against a vacuous match.
    expect(desktop.entries.map((e) => e.name)).toEqual([
      'apm1_2_Proj_.itf',
      'SILTranscriberOffline',
    ]);
    const nested = desktop.entries[0]?.nested;
    expect(nested?.entries.map((e) => e.name)).toEqual([
      'data/A_users.json',
      'data/J_comments.json',
      'fonts/Charis.ttf',
      'media/sub/x.webm',
      'media/take 1.webm',
      'Offline',
      'SILTranscriber',
      'Version',
    ]);
  });

  it('adds file bytes that zipAddLocal reads, under folder/base', async () => {
    const api = webZip();
    const zip = await api.zipOpen();
    await api.zipAddLocal(zip, audioPath, 'media', 'take1.webm');
    const read = await JSZip.loadAsync(await api.zipToBuffer(zip));
    const bytes = await read.file('media/take1.webm')?.async('uint8array');
    expect(bytes && Array.from(bytes)).toEqual(Array.from(audio));
  });

  it('stores JSON text as UTF-8', async () => {
    const api = webZip();
    const zip = await api.zipOpen();
    await api.zipAddJson(zip, 'data/x.json', JSON.stringify('{"a":"é"}'));
    const read = await JSZip.loadAsync(await api.zipToBuffer(zip));
    expect(await read.file('data/x.json')?.async('string')).toBe('{"a":"é"}');
  });

  it('rejects a zipAddJson payload that is not a JSON string', async () => {
    const api = webZip();
    const zip = await api.zipOpen();
    await expect(
      api.zipAddJson(zip, 'data/x.json', JSON.stringify({ a: 1 }))
    ).rejects.toThrow();
  });

  it('has no filesystem: zipOpen(path) rejects, zipWrite writes nothing', async () => {
    const api = webZip();
    await expect(api.zipOpen('C:/x.zip')).rejects.toThrow();
    const zip = await api.zipOpen();
    await expect(api.zipWrite(zip, 'C:/x.zip')).resolves.toBe(false);
  });

  it('rejects calls on a closed handle', async () => {
    const api = webZip();
    const zip = await api.zipOpen();
    await api.zipClose(zip);
    await expect(api.zipAddFile(zip, 'a', 'b')).rejects.toThrow();
  });

  it('propagates a failed local read', async () => {
    const api = createWebZip(async () => {
      throw new Error('no blob');
    });
    const zip = await api.zipOpen();
    await expect(
      api.zipAddLocal(zip, 'local-media:k', 'media', 'a.webm')
    ).rejects.toThrow('no blob');
  });
});
