import { sourceDependentStepIds } from './sourceDependentStepIds';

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
