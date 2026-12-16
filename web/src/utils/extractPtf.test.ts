/* eslint-disable @typescript-eslint/no-require-imports */
import { TextDecoder, TextEncoder } from 'util';
// jsdom lacks these; the Electron renderer has them
Object.assign(global, { TextDecoder, TextEncoder });

describe('extractPtf', () => {
  const from = 'media/02.15_Bitter_water.mp3';
  const to = 'media/02.15_Bitter_water_6893_Exodus.mp3';
  const mediaDoc = {
    data: [
      {
        type: 'mediafiles',
        id: '96022',
        attributes: {
          'audio-url': from,
          s3file: 'team/6893_Exodus/02.15_Bitter_water.mp3',
        },
      },
      // already has its slug
      {
        type: 'mediafiles',
        id: '96023',
        attributes: {
          'audio-url': 'media/EXO015_6893_Exodus.mp3',
          s3file: 'team/6893_Exodus/EXO015_6893_Exodus.mp3',
        },
      },
      // listed, but its file is not in the zip
      {
        type: 'mediafiles',
        id: '96025',
        attributes: {
          'audio-url': 'media/reading.mp3',
          s3file: 'team/42_Luke/reading.mp3',
        },
      },
      // signed url, not a media/ path
      {
        type: 'mediafiles',
        id: '96024',
        attributes: { 'audio-url': 'https://x/a.mp3', s3file: 'a.mp3' },
      },
    ],
  };

  function load(entries: Record<string, unknown>) {
    const api = {
      zipStreamOpen: jest.fn(async () => 'zip1'),
      zipStreamEntries: jest.fn(async () => JSON.stringify(entries)),
      zipStreamEntryData: jest.fn(async () =>
        new TextEncoder().encode(JSON.stringify(mediaDoc))
      ),
      zipStreamClose: jest.fn(async () => undefined),
      zipStreamExtract: jest.fn(async () => true),
    };
    (window as unknown as { api?: unknown }).api = api;
    jest.resetModules();
    return {
      api,
      mod: require('./extractPtf') as typeof import('./extractPtf'),
    };
  }

  // the zip has Bitter_water but not reading.mp3, which stays as it is locally
  it('renames media entries missing their plan slug and returns them by record', async () => {
    const { api, mod } = load({
      'data/Z_attachedmediafiles.json': {},
      'media/02.15_Bitter_water.mp3': {},
    });
    const renames = await mod.extractPtf('C:/x.ptf', 'C:/data');
    expect(api.zipStreamExtract).toHaveBeenCalledWith('C:/x.ptf', 'C:/data', {
      [from]: to,
    });
    expect(renames).toEqual([{ id: '96022', from, to }]);
    expect(api.zipStreamClose).toHaveBeenCalledWith('zip1');
  });

  it('keeps the name of a file that records would rename differently', async () => {
    const { api, mod } = load({
      'data/Z_attachedmediafiles.json': {},
      'media/02.15_Bitter_water.mp3': {},
    });
    // a supporting plan's record shares the file but has another plan folder
    mediaDoc.data.push({
      type: 'mediafiles',
      id: '96099',
      attributes: {
        'audio-url': from,
        s3file: 'team/42_Luke/02.15_Bitter_water.mp3',
      },
    });
    try {
      expect(await mod.extractPtf('C:/x.ptf', 'C:/data')).toEqual([]);
      expect(api.zipStreamExtract).toHaveBeenCalledWith(
        'C:/x.ptf',
        'C:/data',
        {}
      );
    } finally {
      mediaDoc.data.pop();
    }
  });

  it('mediaDocRenames accepts one resource object as data', () => {
    const { mod } = load({});
    expect(mod.mediaDocRenames({ data: mediaDoc.data[0] })).toEqual([
      { id: '96022', from, to },
    ]);
  });

  it('mediaDocRenames prefers the remote id a desktop export keeps in keys', () => {
    const { mod } = load({});
    const rec = {
      ...mediaDoc.data[0],
      id: 'a-long-local-id',
      keys: { remoteId: '96022' },
    };
    expect(mod.mediaDocRenames({ data: [rec] })).toEqual([
      { id: '96022', from, to },
    ]);
  });

  it('mediaDocRenames skips shapes it does not expect', () => {
    const { mod } = load({});
    expect(mod.mediaDocRenames(null)).toEqual([]);
    expect(mod.mediaDocRenames({})).toEqual([]);
    expect(mod.mediaDocRenames({ data: [] })).toEqual([]);
    expect(
      mod.mediaDocRenames({
        data: [
          null,
          { id: '1', attributes: { 'audio-url': 5, s3file: 'a/b/c' } },
          // no id: nothing to point at the file
          { attributes: mediaDoc.data[0]?.attributes },
        ],
      })
    ).toEqual([]);
  });

  it('extracts unchanged when the zip has no mediafile data', async () => {
    const { api, mod } = load({ 'media/a.mp3': {} });
    await mod.extractPtf('C:/x.zip', 'C:/data');
    expect(api.zipStreamEntryData).not.toHaveBeenCalled();
    expect(api.zipStreamExtract).toHaveBeenCalledWith(
      'C:/x.zip',
      'C:/data',
      {}
    );
  });
});
