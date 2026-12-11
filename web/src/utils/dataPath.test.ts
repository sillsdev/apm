/* eslint-disable @typescript-eslint/no-require-imports */
describe('dataPath', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    localStorage.clear();
    localStorage.setItem('home', 'C:\\\\home');
  });

  function load({
    isElectron,
    offlineData,
    existsImpl,
  }: {
    isElectron: boolean;
    offlineData: string;
    existsImpl?: (p: string) => Promise<boolean>;
  }) {
    const api = {
      exists: jest.fn(existsImpl ?? (async () => false)),
    };
    (window as unknown as { api?: any }).api = api;

    jest.doMock('../../api-variable', () => ({
      isElectron,
      API_CONFIG: { offlineData },
    }));

    return {
      api,
      mod: require('./dataPath') as typeof import('./dataPath'),
    };
  }

  it('returns http(s) relPath unchanged when not in electron/offline mode', async () => {
    const { mod } = load({ isElectron: false, offlineData: 'offline' });
    await expect(
      mod.dataPath('https://example.com/file.mp3', mod.PathType.MEDIA)
    ).resolves.toBe('https://example.com/file.mp3');
  });

  it('joins home/offlineData/relPath when offlineData is set and relPath is not http', async () => {
    const { mod } = load({ isElectron: false, offlineData: 'offline' });
    await expect(
      mod.dataPath('media/file.mp3', mod.PathType.MEDIA)
    ).resolves.toBe(
      // path-browserify uses posix separators
      'C:\\\\home/offline/media/file.mp3'
    );
  });

  it('in electron+offline, MEDIA uses decoded filename from URL and returns it if exists', async () => {
    const { mod, api } = load({
      isElectron: true,
      offlineData: 'offline',
      existsImpl: async () => true,
    });
    const url =
      'https://host/some/Folder/Hello%20World.mp3?AWSAccessKeyId=xxx&Signature=yyy';
    const p = await mod.dataPath(url, mod.PathType.MEDIA);

    expect(p).toBe('C:\\\\home/offline/media/Hello World.mp3');
    expect(api.exists).toHaveBeenCalledWith(
      'C:\\\\home/offline/media/Hello World.mp3'
    );
  });

  it('in electron+offline, ZIP uses basename of relPath and preserves local_out.localname', async () => {
    const { mod } = load({ isElectron: true, offlineData: 'offline' });
    const out = { localname: '' };
    // Use a posix-style path here (path-browserify basename treats `C:` specially).
    const p = await mod.dataPath('/x/y/z/file.zip', mod.PathType.ZIP, out);
    // Returned path falls back to joining offline root + relPath when the local candidate doesn't exist.
    expect(p).toBe('C:\\\\home/offline/x/y/z/file.zip');
    // `local_out` captures the *local candidate* (basename for ZIP).
    expect(out.localname).toBe('C:\\\\home/offline/file.zip');
  });

  it('in electron+offline, BURRITO does not basename (keeps tail path)', async () => {
    const { mod } = load({ isElectron: true, offlineData: 'offline' });
    const p = await mod.dataPath(
      'burrito/TST/text/metadata.json',
      mod.PathType.BURRITO
    );
    expect(p).toBe('C:\\\\home/offline/burrito/TST/text/metadata.json');
  });

  it('in electron+offline, REFERENCE_TEXT keeps the chapter path under referencetext', async () => {
    const { mod } = load({ isElectron: true, offlineData: 'offline' });
    const out = { localname: '' };
    await mod.dataPath(
      'BSB/JHN/3.simple.json',
      mod.PathType.REFERENCE_TEXT,
      out
    );
    expect(out.localname).toBe(
      'C:\\\\home/offline/referencetext/BSB/JHN/3.simple.json'
    );
  });

  it('dataPath() still returns the offline data root when that folder does not exist yet', async () => {
    const { mod } = load({
      isElectron: true,
      offlineData: 'transcriber',
      existsImpl: async () => false,
    });
    // ElectronImport / ProjectDownload call dataPath() then createFolder(where)
    await expect(mod.dataPath()).resolves.toBe('C:\\\\home/transcriber');
  });

  it('returns empty string when offlineData is empty and relPath is not http', async () => {
    const { mod } = load({ isElectron: false, offlineData: '' });
    await expect(
      mod.dataPath('media/file.mp3', mod.PathType.MEDIA)
    ).resolves.toBe('');
  });

  it('adds the plan slug from the S3 folder when the file name lacks it', async () => {
    const { mod } = load({ isElectron: true, offlineData: 'offline' });
    const out = { localname: '' };
    await mod.dataPath(
      'https://bucket.s3.amazonaws.com/team/6893_Exodus/02.15_Bitter_water.mp3?X=y',
      mod.PathType.MEDIA,
      out
    );
    expect(out.localname).toBe(
      'C:\\\\home/offline/media/02.15_Bitter_water_6893_Exodus.mp3'
    );
  });

  it('keeps an S3 file name that already ends with the plan slug', async () => {
    const { mod } = load({ isElectron: true, offlineData: 'offline' });
    const out = { localname: '' };
    await mod.dataPath(
      'https://bucket.s3.amazonaws.com/team/6893_Exodus/EXO015_022_l6893_Exodus.mp3',
      mod.PathType.MEDIA,
      out
    );
    expect(out.localname).toBe(
      'C:\\\\home/offline/media/EXO015_022_l6893_Exodus.mp3'
    );
  });

  it('a bare s3file with its plan slug names the file a signed url downloads', async () => {
    // download (signed url) and the missing-files scan (bare s3file) must agree
    const { mod } = load({ isElectron: true, offlineData: 'offline' });
    const fromUrl = { localname: '' };
    await mod.dataPath(
      'https://bucket.s3.amazonaws.com/team/42_Luke/intro.mp3?X=y',
      mod.PathType.MEDIA,
      fromUrl
    );
    const fromBare = { localname: '' };
    await mod.dataPath(
      mod.addPlanSlug('intro.mp3', '42_Luke'),
      mod.PathType.MEDIA,
      fromBare
    );
    expect(fromBare.localname).toBe(fromUrl.localname);
  });

  it('addPlanSlug leaves names alone without a slug', () => {
    const { mod } = load({ isElectron: true, offlineData: 'offline' });
    expect(mod.addPlanSlug('a.mp3', undefined)).toBe('a.mp3');
    expect(mod.addPlanSlug('a.mp3', 'p1')).toBe('a_p1.mp3');
    // offline recordings: the slug is there, before a .verNN
    expect(mod.addPlanSlug('media/a_lp1.ver02.mp3', 'p1')).toBe(
      'media/a_lp1.ver02.mp3'
    );
    // another plan's slug that contains this one is not this slug
    expect(mod.addPlanSlug('intro_142_Luke.mp3', '42_Luke')).toBe(
      'intro_142_Luke_42_Luke.mp3'
    );
    expect(mod.addPlanSlug('intro_42_Luke__a1b2.mp3', '42_Luke')).toBe(
      'intro_42_Luke__a1b2.mp3'
    );
    // a slug followed by another plan's slug is not the end of the name
    expect(mod.addPlanSlug('intro_42_Luke_43_Acts.mp3', '42_Luke')).toBe(
      'intro_42_Luke_43_Acts_42_Luke.mp3'
    );
  });

  it('inMediaFolder refuses names that decode past the media folder', async () => {
    const { mod } = load({ isElectron: true, offlineData: 'offline' });
    const local = async (name: string) => {
      const out = { localname: '' };
      await mod.dataPath(name, mod.PathType.MEDIA, out);
      return out.localname;
    };
    expect(mod.inMediaFolder(await local('media/sub%2Fa.mp3'))).toBe(true);
    expect(mod.inMediaFolder(await local('media/..%2F..%2Fx.exe'))).toBe(false);
    expect(mod.inMediaFolder(await local('media/..%5C..%5Cx.exe'))).toBe(false);
  });

  it('ptfMediaPath adds the plan slug from the s3file folder to media/ paths', () => {
    const { mod } = load({ isElectron: true, offlineData: 'offline' });
    expect(
      mod.ptfMediaPath(
        'media/02.15_Bitter_water.mp3',
        'team/6893_Exodus/02.15_Bitter_water.mp3'
      )
    ).toBe('media/02.15_Bitter_water_6893_Exodus.mp3');
    // no folder in s3file, or not a media/ path: unchanged
    expect(mod.ptfMediaPath('media/a.mp3', 'a.mp3')).toBe('media/a.mp3');
    expect(mod.ptfMediaPath('https://x/a.mp3', 'team/p/a.mp3')).toBe(
      'https://x/a.mp3'
    );
  });

  it('s3.amazonaws fallback re-tries filename extraction when first exists fails', async () => {
    const seen: string[] = [];
    const { mod, api } = load({
      isElectron: true,
      offlineData: 'offline',
      existsImpl: async (p: string) => {
        seen.push(p);
        return seen.length === 2; // fail first, succeed second
      },
    });
    const url =
      'https://sil-transcriber-userfiles-dev.s3.amazonaws.com/noorg/Dir%2FWeird%20Name.mp3?AWSAccessKeyId=xxx';
    const p = await mod.dataPath(url, mod.PathType.MEDIA);

    expect(api.exists).toHaveBeenCalledTimes(2);
    // `%2F` decodes to `/`, preserving the subpath under `media/`.
    expect(p).toBe('C:\\\\home/offline/media/Dir/Weird Name.mp3');
  });
});
