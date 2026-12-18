import MemorySource from '@orbit/memory';
import { RecordKeyMap } from '@orbit/records';
import type { MediaFileD } from '../model';
import { schema } from '../schema';
import { isAutosaveFileName, promoteAutosave } from './autosaveMedia';

interface Version {
  id: string;
  version: number;
  file?: string;
}

/** A store holding these versions, which are autosaves unless given a file. */
const seed = async (...versions: Version[]) => {
  const memory = new MemorySource({ schema, keyMap: new RecordKeyMap() });
  await memory.update((t) =>
    versions.map((v) =>
      t.addRecord({
        type: 'mediafile',
        id: v.id,
        attributes: {
          versionNumber: v.version,
          originalFile: v.file ?? 'base_autosave.wav',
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
});
