import { applyStepComplete, stepsCompleteThrough } from './applyStepComplete';
import { StepComplete } from '../model';

describe('applyStepComplete', () => {
  const base: StepComplete[] = [
    { stepid: '1', complete: true, name: 'Record' },
    { stepid: '2', complete: false, name: 'Transcribe' },
  ];

  it('updates an existing step immutably', () => {
    const next = applyStepComplete(base, '2', true, 'Transcribe');
    expect(next).not.toBe(base);
    expect(next[1]).toEqual({
      stepid: '2',
      complete: true,
      name: 'Transcribe',
    });
    expect(base[1].complete).toBe(false);
  });

  it('adds the first step to an empty list', () => {
    expect(applyStepComplete([], '1', true, 'Record')).toEqual([
      { stepid: '1', complete: true, name: 'Record' },
    ]);
  });

  it('appends a missing step', () => {
    const next = applyStepComplete(base, '3', true, 'Review');
    expect(next).toHaveLength(3);
    expect(next[2]).toEqual({ stepid: '3', complete: true, name: 'Review' });
  });

  it('returns the same array when nothing changes', () => {
    expect(applyStepComplete(base, '1', true, 'Record')).toBe(base);
  });

  it('keeps prior updates when applied sequentially', () => {
    let list = base;
    list = applyStepComplete(list, '2', false, 'Transcribe');
    list = applyStepComplete(list, '1', false, 'Record');
    expect(list).toEqual([
      { stepid: '1', complete: false, name: 'Record' },
      { stepid: '2', complete: false, name: 'Transcribe' },
    ]);
  });
});

describe('stepsCompleteThrough', () => {
  const steps = [
    { id: 'a', attributes: { sequencenum: 2, name: 'Transcribe' } },
    { id: 'b', attributes: { sequencenum: 1, name: 'Record' } },
    { id: 'c', attributes: { sequencenum: 3, name: 'Review' } },
  ];

  it('marks steps in sequence order through the target', () => {
    expect(stepsCompleteThrough(steps, 'a', (id) => `r-${id}`)).toEqual([
      { stepid: 'r-b', complete: true, name: 'Record' },
      { stepid: 'r-a', complete: true, name: 'Transcribe' },
    ]);
  });

  it('does not mutate the input steps array', () => {
    const copy = steps.map((s) => ({ ...s, attributes: { ...s.attributes } }));
    stepsCompleteThrough(steps, 'c', (id) => id);
    expect(steps.map((s) => s.attributes.sequencenum)).toEqual(
      copy.map((s) => s.attributes.sequencenum)
    );
  });

  it('returns undefined for an unknown step so nothing is written', () => {
    expect(stepsCompleteThrough(steps, 'zzz', (id) => id)).toBeUndefined();
  });

  it('returns undefined for an empty step list', () => {
    expect(stepsCompleteThrough([], 'a', (id) => id)).toBeUndefined();
  });

  it('marks only the first step when it is the target', () => {
    expect(stepsCompleteThrough(steps, 'b', (id) => id)).toEqual([
      { stepid: 'b', complete: true, name: 'Record' },
    ]);
  });

  describe('with a blocked step', () => {
    const isBlocked = (id: string) => id === 'a';

    it('leaves a blocked step out when it was not complete', () => {
      expect(
        stepsCompleteThrough(steps, 'c', (id) => id, { isBlocked, base: [] })
      ).toEqual([
        { stepid: 'b', complete: true, name: 'Record' },
        { stepid: 'c', complete: true, name: 'Review' },
      ]);
    });

    it('keeps the saved state of a blocked step', () => {
      const done = { stepid: 'a', complete: true, name: 'Transcribe' };
      expect(
        stepsCompleteThrough(steps, 'c', (id) => id, {
          isBlocked,
          base: [done],
        })
      ).toEqual([
        { stepid: 'b', complete: true, name: 'Record' },
        done,
        { stepid: 'c', complete: true, name: 'Review' },
      ]);
      const undone = { ...done, complete: false };
      expect(
        stepsCompleteThrough(steps, 'c', (id) => id, {
          isBlocked,
          base: [undone],
        })?.[1]
      ).toBe(undone);
    });

    it('does not complete the target when it is blocked', () => {
      expect(
        stepsCompleteThrough(steps, 'a', (id) => id, { isBlocked, base: [] })
      ).toEqual([{ stepid: 'b', complete: true, name: 'Record' }]);
    });
  });
});
