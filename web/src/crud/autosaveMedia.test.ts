import MemorySource from '@orbit/memory';
import { RecordKeyMap } from '@orbit/records';
import type { MediaFileD } from '../model';
import { schema } from '../schema';
import {
  isAutosaveFileName,
  promoteAutosave,
  removeWaitingAutosaves,
} from './autosaveMedia';

interface Version {
  id: string;
  version: number;
  file?: string;
  /** Where its audio is; a web take still Upload Pending has `local-media:`. */
  audioUrl?: string;
  remoteId?: string;
}

/** A store holding these versions, which are autosaves unless given a file. */
const seed = async (...versions: Version[]) => {
  const memory = new MemorySource({ schema, keyMap: new RecordKeyMap() });
  await memory.update((t) =>
    versions.map((v) =>
      t.addRecord({
        type: 'mediafile',
        id: v.id,
        ...(v.remoteId ? { keys: { remoteId: v.remoteId } } : {}),
        attributes: {
          versionNumber: v.version,
          originalFile: v.file ?? 'base_autosave.wav',
          audioUrl: v.audioUrl,
        },
        relationships: {
          passage: { data: { type: 'passage', id: 'p1' } },
        },
      })
    )
  );
  return memory;
};

const storedIds = (memory: MemorySource) =>
  (memory.cache.query((q) => q.findRecords('mediafile')) as MediaFileD[])
    .map((m) => m.id)
    .sort();

describe('autosaveMedia', () => {
  it.each([
    [undefined, false],
    [null, false],
    ['', false],
    ['base.wav', false],
    ['base_autosave.wav', true],
  ])('isAutosaveFileName(%p) is %p', (name, expected) => {
    expect(isAutosaveFileName(name)).toBe(expected);
  });

  describe('promoteAutosave', () => {
    const fileOf = (memory: MemorySource, id: string) =>
      (
        memory.cache.query((q) =>
          q.findRecord({ type: 'mediafile', id })
        ) as MediaFileD
      ).attributes;

    it('renames the latest autosave to a permanent version', async () => {
      const memory = await seed(
        { id: 'auto1', version: 1 },
        { id: 'auto2', version: 2 }
      );

      await promoteAutosave(memory, 'p1', 'u1');

      expect(fileOf(memory, 'auto2')).toMatchObject({
        originalFile: 'base.wav',
        versionNumber: 2,
      });
      expect(fileOf(memory, 'auto1').originalFile).toBe('base_autosave.wav');
      expect(storedIds(memory)).toEqual(['auto1', 'auto2']);
    });

    it('leaves a latest version that is already permanent', async () => {
      const memory = await seed(
        { id: 'auto1', version: 1 },
        { id: 'perm2', version: 2, file: 'base.wav' }
      );

      await promoteAutosave(memory, 'p1', 'u1');

      expect(fileOf(memory, 'perm2').originalFile).toBe('base.wav');
      expect(fileOf(memory, 'auto1').originalFile).toBe('base_autosave.wav');
    });
  });

  // TT-7904: #946 took out the autosave cleanup, but a web take still Upload
  // Pending is never updated in place, so each autosave leaves one behind.
  describe('removeWaitingAutosaves', () => {
    it('removes the autosaves that are only on this device, except the one kept', async () => {
      const memory = await seed(
        { id: 'old', version: 1, audioUrl: 'local-media:old' },
        { id: 'new', version: 2, audioUrl: 'local-media:new' }
      );

      await removeWaitingAutosaves(memory, 'p1', 'new');

      expect(storedIds(memory)).toEqual(['new']);
    });

    it('leaves autosaves on the server and permanent versions', async () => {
      const memory = await seed(
        { id: 'server', version: 1, audioUrl: 'x.wav', remoteId: '7' },
        {
          id: 'saved',
          version: 2,
          file: 'base.wav',
          audioUrl: 'local-media:saved',
        },
        { id: 'file', version: 3, audioUrl: 'media/base_autosave.wav' }
      );

      await removeWaitingAutosaves(memory, 'p1');

      expect(storedIds(memory)).toEqual(['file', 'saved', 'server']);
    });
  });
});
