import type { MediaFileD } from '../../model';
import {
  survivingTake,
  survivingTakeOutputSlugs,
} from './useSurvivingTakeOutputs';

jest.mock('../../crud', () => ({
  related: (
    rec: { relationships?: Record<string, { data?: { id?: string } | null }> },
    rel: string
  ) => rec?.relationships?.[rel]?.data?.id,
  remoteIdGuid: jest.fn(),
  useArtifactType: jest.fn(),
}));
jest.mock('../../crud/autosaveMedia', () => ({
  isAutosaveMedia: (m?: { attributes?: { originalFile?: string } }) =>
    (m?.attributes?.originalFile ?? '').includes('_autosave'),
}));
jest.mock('../../crud/stepToolSettings', () => ({
  parseStepSettings: jest.fn(),
}));
jest.mock('../../hoc/useOrbitData', () => ({ useOrbitData: jest.fn() }));
jest.mock('../../context/useGlobal', () => ({ useGlobal: jest.fn() }));

const rel = (id?: string) => (id ? { data: { id } } : { data: null });

const media = (
  id: string,
  opts: {
    passage?: string;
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
      passage: rel(opts.passage),
      artifactType: rel(opts.artifact),
      sourceMedia: rel(opts.source),
    },
  }) as unknown as MediaFileD;

const isVernacular = (m: MediaFileD) =>
  !(m.relationships as { artifactType?: { data?: unknown } }).artifactType
    ?.data;
const slugOf = (id: string | null) =>
  ({ 'at-careful': 'carefulspeech', 'at-pbt': 'backtranslation' })[id ?? ''];

describe('survivingTake', () => {
  it('returns the highest other vernacular version of the passage', () => {
    const files = [
      media('v1', { passage: 'p1', version: 1 }),
      media('v2', { passage: 'p1', version: 2 }),
      media('v3', { passage: 'p1', version: 3 }),
      media('other', { passage: 'p2', version: 9 }),
      media('clause', { passage: 'p1', version: 7, artifact: 'at-careful' }),
    ];
    expect(survivingTake(files, 'p1', 'v3', isVernacular)?.id).toBe('v2');
  });

  it('prefers a permanent version to an autosave with the same number', () => {
    const files = [
      media('auto', { passage: 'p1', version: 2, autosave: true }),
      media('perm', { passage: 'p1', version: 2 }),
      media('v3', { passage: 'p1', version: 3 }),
    ];
    expect(survivingTake(files, 'p1', 'v3', isVernacular)?.id).toBe('perm');
  });

  it('returns nothing when the removed take was the only one', () => {
    const files = [media('v1', { passage: 'p1' })];
    expect(survivingTake(files, 'p1', 'v1', isVernacular)).toBeUndefined();
  });
});

describe('survivingTakeOutputSlugs', () => {
  it('is null when no take survives', () => {
    const files = [media('v1', { passage: 'p1' })];
    expect(
      survivingTakeOutputSlugs(files, 'p1', 'v1', isVernacular, slugOf)
    ).toBeNull();
  });

  it('is empty when the surviving take has no clause recordings', () => {
    const files = [
      media('v1', { passage: 'p1', version: 1 }),
      media('v2', { passage: 'p1', version: 2 }),
      media('c2', { passage: 'p1', artifact: 'at-careful', source: 'v2' }),
    ];
    expect(
      survivingTakeOutputSlugs(files, 'p1', 'v2', isVernacular, slugOf)
    ).toEqual(new Set());
  });

  it('lists the artifact slugs built from the surviving take', () => {
    const files = [
      media('v1', { passage: 'p1', version: 1 }),
      media('v2', { passage: 'p1', version: 2 }),
      media('c1', { passage: 'p1', artifact: 'at-careful', source: 'v1' }),
      media('b1', { passage: 'p1', artifact: 'at-pbt', source: 'v1' }),
      media('c2', { passage: 'p1', artifact: 'at-careful', source: 'v2' }),
    ];
    expect(
      survivingTakeOutputSlugs(files, 'p1', 'v2', isVernacular, slugOf)
    ).toEqual(new Set(['carefulspeech', 'backtranslation']));
  });

  it('marks a surviving take whose transcription was submitted', () => {
    const files = [
      media('v1', {
        passage: 'p1',
        version: 1,
        transcription: 'In the beginning',
        state: 'transcribed',
      }),
      media('v2', { passage: 'p1', version: 2 }),
    ];
    expect(
      survivingTakeOutputSlugs(files, 'p1', 'v2', isVernacular, slugOf)
    ).toEqual(new Set(['vernacularTranscription']));
  });

  it('does not mark a surviving take with only a draft or empty transcription', () => {
    const files = [
      media('v1', {
        passage: 'p1',
        version: 1,
        transcription: 'half done',
        state: 'transcribing',
      }),
      media('v2', {
        passage: 'p1',
        version: 2,
        transcription: '  ',
        state: 'transcribed',
      }),
      media('v3', { passage: 'p1', version: 3 }),
    ];
    expect(
      survivingTakeOutputSlugs(files, 'p1', 'v3', isVernacular, slugOf)
    ).toEqual(new Set());
    expect(
      survivingTakeOutputSlugs(files, 'p1', 'v2', isVernacular, slugOf)
    ).toEqual(new Set());
  });
});
