import MemorySource from '@orbit/memory';
import { schema } from '../schema';
import { versionReplacements } from './versionReplacements';

const link = (type: string, id: string) => ({ data: { type, id } });

describe('versionReplacements', () => {
  it("loads only that version's replacements, leaving out any without audio", async () => {
    const memory = new MemorySource({ schema });
    const add = (id: string, versionId: string) =>
      memory.update((t) => [
        t.addRecord({
          type: 'mediafile',
          id: `clip-${id}`,
          attributes: { topic: id, note: 'Slow', performedBy: 'Ana' },
        }),
        t.addRecord({
          type: 'mediareplacement',
          id,
          attributes: { selectionStart: 0, selectionEnd: 2 },
          relationships: {
            passage: link('passage', 'p1'),
            replacementMediafile: link('mediafile', `clip-${id}`),
            outputMediafile: link('mediafile', versionId),
          },
        }),
      ]);
    await add('intro', 'v2');
    await add('no-audio', 'v2');
    await add('older', 'v1');
    const audio = new Blob(['clip'], { type: 'audio/wav' });

    const loaded = await versionReplacements(memory, 'p1', 'v2', async (id) =>
      id === 'clip-no-audio' ? undefined : audio
    );

    expect(loaded).toEqual([
      {
        id: 'intro',
        title: 'intro',
        note: 'Slow',
        name: 'Ana',
        selection: { start: 0, end: 2 },
        audio,
        versionId: 'v2',
      },
    ]);
  });
});
