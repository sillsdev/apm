/* eslint-disable @typescript-eslint/no-require-imports */
import { TextDecoder, TextEncoder } from 'util';
// jsdom lacks these; the Electron renderer has them
Object.assign(global, { TextDecoder, TextEncoder });

describe('extractPtf', () => {
  const mediaDoc = {
    data: [
      {
        attributes: {
          'audio-url': 'media/02.15_Bitter_water.mp3',
          s3file: 'team/6893_Exodus/02.15_Bitter_water.mp3',
        },
      },
      // already has its slug
      {
        attributes: {
          'audio-url': 'media/EXO015_6893_Exodus.mp3',
          s3file: 'team/6893_Exodus/EXO015_6893_Exodus.mp3',
        },
      },
      // signed url, not a media/ path
      { attributes: { 'audio-url': 'https://x/a.mp3', s3file: 'a.mp3' } },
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

  it('renames media entries missing their plan slug', async () => {
    const { api, mod } = load({
      'data/Z_attachedmediafiles.json': {},
      'media/02.15_Bitter_water.mp3': {},
    });
    const rename = await mod.extractPtf('C:/x.ptf', 'C:/data');
    const expected = {
      'media/02.15_Bitter_water.mp3':
        'media/02.15_Bitter_water_6893_Exodus.mp3',
    };
    expect(api.zipStreamExtract).toHaveBeenCalledWith(
      'C:/x.ptf',
      'C:/data',
      expected
    );
    expect(rename).toEqual(expected);
    expect(api.zipStreamClose).toHaveBeenCalledWith('zip1');
  });

  it('mediaDocRenames accepts one resource object as data', () => {
    const { mod } = load({});
    expect(mod.mediaDocRenames({ data: mediaDoc.data[0] })).toEqual({
      'media/02.15_Bitter_water.mp3':
        'media/02.15_Bitter_water_6893_Exodus.mp3',
    });
  });

  it('mediaDocRenames skips shapes it does not expect', () => {
    const { mod } = load({});
    expect(mod.mediaDocRenames(null)).toEqual({});
    expect(mod.mediaDocRenames({})).toEqual({});
    expect(mod.mediaDocRenames({ data: [] })).toEqual({});
    expect(
      mod.mediaDocRenames({
        data: [null, { attributes: { 'audio-url': 5, s3file: 'a/b/c' } }],
      })
    ).toEqual({});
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
