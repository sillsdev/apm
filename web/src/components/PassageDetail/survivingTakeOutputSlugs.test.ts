// The real module pulls in the logging stack; keep its file-name rule.
jest.mock('../../crud/autosaveMedia', () => ({
  isAutosaveMedia: (m?: { attributes?: { originalFile?: string } }) =>
    (m?.attributes?.originalFile ?? '').includes('_autosave'),
}));

import type { MediaFileD } from '../../model';
import { survivingTakeOutputSlugs } from './survivingTakeOutputSlugs';

const rel = (id?: string) => (id ? { data: { id } } : { data: null });

const media = (
  id: string,
  opts: {
    version?: number;
    artifact?: string;
    source?: string;
    autosave?: boolean;
    transcription?: string;
    state?: string;
  } = {}
) =>
  ({
    id,
    type: 'mediafile',
    attributes: {
      versionNumber: opts.version ?? 1,
      originalFile: opts.autosave ? `${id}_autosave.wav` : `${id}.wav`,
      transcription: opts.transcription,
      transcriptionstate: opts.state,
    },
    relationships: {
      artifactType: rel(opts.artifact),
      sourceMedia: rel(opts.source),
    },
  }) as unknown as MediaFileD;

const slugOf = (id: string | null) =>
  ({ 'at-careful': 'carefulspeech', 'at-pbt': 'backtranslation' })[id ?? ''] ??
  'vernacular';

// Newest first, as getAllMediaRecs returns a passage's media.
describe('survivingTakeOutputSlugs', () => {
  it('is null when the removed take was the only one', () => {
    expect(survivingTakeOutputSlugs([media('v1')], 'v1', slugOf)).toBeNull();
  });

  it('is null when only clause recordings are left', () => {
    const files = [
      media('v1'),
      media('c1', { artifact: 'at-careful', source: 'v1' }),
    ];
    expect(survivingTakeOutputSlugs(files, 'v1', slugOf)).toBeNull();
  });

  it('is empty when the surviving take has no clause recordings', () => {
    const files = [
      media('v2', { version: 2 }),
      media('c2', { artifact: 'at-careful', source: 'v2' }),
      media('v1', { version: 1 }),
    ];
    expect(survivingTakeOutputSlugs(files, 'v2', slugOf)).toEqual(new Set());
  });

  it('lists the outputs of the newest other take only', () => {
    const files = [
      media('v3', { version: 3 }),
      media('c3', { artifact: 'at-careful', source: 'v3' }),
      media('v2', { version: 2 }),
      media('b2', { artifact: 'at-pbt', source: 'v2' }),
      media('v1', { version: 1 }),
      media('c1', { artifact: 'at-careful', source: 'v1' }),
    ];
    expect(survivingTakeOutputSlugs(files, 'v3', slugOf)).toEqual(
      new Set(['backtranslation'])
    );
  });

  it('lists every artifact built from the surviving take', () => {
    const files = [
      media('v2', { version: 2 }),
      media('v1', { version: 1 }),
      media('c1', { artifact: 'at-careful', source: 'v1' }),
      media('b1', { artifact: 'at-pbt', source: 'v1' }),
    ];
    expect(survivingTakeOutputSlugs(files, 'v2', slugOf)).toEqual(
      new Set(['carefulspeech', 'backtranslation'])
    );
  });

  it('uses a permanent version over an autosave with the same number', () => {
    const files = [
      media('v3', { version: 3 }),
      media('auto', { version: 2, autosave: true }),
      media('perm', { version: 2 }),
      media('c-perm', { artifact: 'at-careful', source: 'perm' }),
    ];
    expect(survivingTakeOutputSlugs(files, 'v3', slugOf)).toEqual(
      new Set(['carefulspeech'])
    );
  });

  it('marks a surviving take whose transcription was submitted', () => {
    const files = [
      media('v2', { version: 2 }),
      media('v1', {
        transcription: 'In the beginning',
        state: 'transcribed',
      }),
    ];
    expect(survivingTakeOutputSlugs(files, 'v2', slugOf)).toEqual(
      new Set(['vernacular'])
    );
  });

  it('does not mark a surviving take with only a draft or blank transcription', () => {
    const files = [
      media('v3', { version: 3 }),
      media('v2', { version: 2, transcription: '  ', state: 'transcribed' }),
      media('v1', { transcription: 'half done', state: 'transcribing' }),
    ];
    expect(survivingTakeOutputSlugs(files, 'v3', slugOf)).toEqual(new Set());
    expect(survivingTakeOutputSlugs(files.slice(1), 'v2', slugOf)).toEqual(
      new Set()
    );
  });
});
