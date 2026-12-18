import { ArtifactTypeSlug } from '../../crud/artifactTypeSlug';
import {
  dependentStepIdsToClear,
  type StepSource,
} from './dependentStepIdsToClear';

const step = (id: string, sequencenum: number, tool: string) => ({
  id,
  attributes: { sequencenum, tool: JSON.stringify({ tool }) },
});

const boldSteps = [
  step('prompt', 0, 'prompt'),
  step('record', 1, 'record'),
  step('careful', 2, 'carefulSpeech'),
  step('pbt', 3, 'phraseBackTranslate'),
  step('transcribe', 4, 'transcribe'),
  step('discuss', 5, 'discuss'),
  step('done', 6, 'done'),
];

const transcribesVernacular = () => ArtifactTypeSlug.Vernacular;
const transcribesCarefulSpeech = () => ArtifactTypeSlug.CarefulSpeech;

describe('dependentStepIdsToClear', () => {
  it('clears every later step built from the source recording when no take survives', () => {
    expect(
      dependentStepIdsToClear(boldSteps, 'record', null, transcribesVernacular)
    ).toEqual(['careful', 'pbt', 'transcribe']);
  });

  it('ignores dependent tools that come before the record step', () => {
    const steps = [
      step('careful-early', 0, 'carefulSpeech'),
      step('record', 1, 'record'),
      step('careful', 2, 'carefulSpeech'),
    ];
    expect(
      dependentStepIdsToClear(steps, 'record', null, transcribesVernacular)
    ).toEqual(['careful']);
  });

  it('clears nothing when the record step is unknown', () => {
    expect(
      dependentStepIdsToClear(boldSteps, 'missing', null, transcribesVernacular)
    ).toEqual([]);
  });

  it('clears nothing for an empty workflow', () => {
    expect(
      dependentStepIdsToClear([], 'record', null, transcribesVernacular)
    ).toEqual([]);
  });

  it('clears nothing when the record step is last', () => {
    expect(
      dependentStepIdsToClear(
        boldSteps.slice(0, 2),
        'record',
        null,
        transcribesVernacular
      )
    ).toEqual([]);
  });

  it('clears every dependent step when the surviving take has no outputs', () => {
    expect(
      dependentStepIdsToClear(
        boldSteps,
        'record',
        new Set(),
        transcribesVernacular
      )
    ).toEqual(['careful', 'pbt', 'transcribe']);
  });

  it('keeps the steps whose outputs the surviving take still has', () => {
    expect(
      dependentStepIdsToClear(
        boldSteps,
        'record',
        new Set([ArtifactTypeSlug.CarefulSpeech, ArtifactTypeSlug.Vernacular]),
        transcribesVernacular
      )
    ).toEqual(['pbt']);
  });

  it('checks a vernacular transcription step against the take transcription, not clause recordings', () => {
    expect(
      dependentStepIdsToClear(
        boldSteps,
        'record',
        new Set([ArtifactTypeSlug.CarefulSpeech]),
        transcribesVernacular
      )
    ).toEqual(['pbt', 'transcribe']);
  });

  it('keeps a vernacular transcription step when the surviving take is transcribed', () => {
    expect(
      dependentStepIdsToClear(
        boldSteps,
        'record',
        new Set([ArtifactTypeSlug.Vernacular]),
        transcribesVernacular
      )
    ).toEqual(['careful', 'pbt']);
  });

  it('keeps a careful speech transcription step when the surviving take has careful speech', () => {
    expect(
      dependentStepIdsToClear(
        boldSteps,
        'record',
        new Set([ArtifactTypeSlug.CarefulSpeech]),
        transcribesCarefulSpeech
      )
    ).toEqual(['pbt']);
  });

  it('checks each transcription step against the artifact it transcribes', () => {
    const transcribesPbt = (s: StepSource) =>
      s.id === 'transcribe'
        ? ArtifactTypeSlug.PhraseBackTranslation
        : ArtifactTypeSlug.Vernacular;
    expect(
      dependentStepIdsToClear(
        boldSteps,
        'record',
        new Set([ArtifactTypeSlug.CarefulSpeech]),
        transcribesPbt
      )
    ).toEqual(['pbt', 'transcribe']);
  });
});
