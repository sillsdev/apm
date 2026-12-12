import {
  dependentStepIdsToClear,
  sourceDependentStepIds,
} from './sourceDependentStepIds';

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

describe('sourceDependentStepIds', () => {
  it('returns later steps built from the source recording', () => {
    expect(sourceDependentStepIds(boldSteps, 'record')).toEqual([
      'careful',
      'pbt',
      'transcribe',
    ]);
  });

  it('ignores dependent tools that come before the record step', () => {
    const steps = [
      step('careful-early', 0, 'carefulSpeech'),
      step('record', 1, 'record'),
      step('careful', 2, 'carefulSpeech'),
    ];
    expect(sourceDependentStepIds(steps, 'record')).toEqual(['careful']);
  });

  it('returns nothing when the record step is unknown', () => {
    expect(sourceDependentStepIds(boldSteps, 'missing')).toEqual([]);
  });

  it('returns nothing for an empty workflow', () => {
    expect(sourceDependentStepIds([], 'record')).toEqual([]);
  });

  it('returns nothing when the record step is last', () => {
    expect(sourceDependentStepIds(boldSteps.slice(0, 2), 'record')).toEqual([]);
  });
});

describe('dependentStepIdsToClear', () => {
  const noTranscribeSetting = () => null;

  it('clears every dependent step when no take survives', () => {
    expect(
      dependentStepIdsToClear(boldSteps, 'record', null, noTranscribeSetting)
    ).toEqual(['careful', 'pbt', 'transcribe']);
  });

  it('clears every dependent step when the surviving take has no outputs', () => {
    expect(
      dependentStepIdsToClear(
        boldSteps,
        'record',
        new Set(),
        noTranscribeSetting
      )
    ).toEqual(['careful', 'pbt', 'transcribe']);
  });

  it('keeps the steps whose outputs the surviving take still has', () => {
    expect(
      dependentStepIdsToClear(
        boldSteps,
        'record',
        new Set(['carefulspeech']),
        noTranscribeSetting
      )
    ).toEqual(['pbt']);
  });

  it('checks a transcription step against the artifact it transcribes', () => {
    const transcribesPbt = (s: { id: string }) =>
      s.id === 'transcribe' ? 'backtranslation' : null;
    expect(
      dependentStepIdsToClear(
        boldSteps,
        'record',
        new Set(['carefulspeech']),
        transcribesPbt
      )
    ).toEqual(['pbt', 'transcribe']);
  });
});
