import { act, renderHook } from '@testing-library/react';
import type { RecordOperation } from '@orbit/records';
import { useStepCompleteWriter } from './useStepCompleteWriter';

let mockPassageStepComplete = '';
const mockUpdate = jest.fn((_ops: RecordOperation[]) => Promise.resolve());
const mockMemory = { keyMap: undefined, update: mockUpdate };

jest.mock('./useGlobal', () => ({
  useGlobal: (key: string) => [key === 'memory' ? mockMemory : undefined],
}));
jest.mock('../crud/tryFindRecord', () => ({
  findRecord: (_memory: unknown, table: string, id: string) =>
    table === 'passage'
      ? {
          id,
          type: 'passage',
          attributes: { stepComplete: mockPassageStepComplete },
        }
      : undefined,
}));
jest.mock('../crud/remoteId', () => ({
  remoteId: () => undefined,
  remoteIdGuid: () => undefined,
}));
jest.mock('../crud/updatePassageState', () => ({
  AddPassageStateChangeToOps: jest.fn(),
}));
jest.mock('../model/baseModel', () => ({ UpdateLastModifiedBy: () => [] }));
jest.mock('../crud/useOrgWorkflowSteps', () => ({
  useOrgWorkflowSteps: () => ({ localizedWorkStep: (name: string) => name }),
}));
jest.mock('../hoc/SnackBar', () => ({
  useSnackBar: () => ({ showMessage: jest.fn() }),
}));
jest.mock('../selector', () => ({
  passageDetailStepCompleteSelector: jest.fn(),
}));
jest.mock('react-redux', () => ({
  useSelector: () => ({ title: 'Complete', incomplete: 'Incomplete' }),
  shallowEqual: jest.fn(),
}));
jest.mock('../utils', () => ({
  infoMsg: jest.fn(),
  logError: jest.fn(),
  Severity: { error: 'error' },
}));

const steps = [
  { id: 'rec', attributes: { sequencenum: 1, name: 'Record' } },
  { id: 'check', attributes: { sequencenum: 2, name: 'ConsultantCheck' } },
  { id: 'review', attributes: { sequencenum: 3, name: 'Review' } },
];

/** The stepComplete JSON the last write saved. */
const savedStepComplete = () => {
  const ops = mockUpdate.mock.calls.at(-1)?.[0] ?? [];
  const op = ops.find(
    (o) => (o as { attribute?: string }).attribute === 'stepComplete'
  ) as { value: string } | undefined;
  return JSON.parse(op?.value ?? '{}');
};

const renderWriter = (isStepBlocked?: (stepId: string) => boolean) =>
  renderHook(() =>
    useStepCompleteWriter({
      pasId: 'p1',
      orgWorkflowSteps: steps,
      onSaved: jest.fn(),
      isStepBlocked,
    })
  ).result.current;

describe('useStepCompleteWriter setStepCompleteTo', () => {
  beforeEach(() => {
    mockUpdate.mockClear();
    mockPassageStepComplete = '';
  });

  it('completes every step through the target', async () => {
    const { setStepCompleteTo } = renderWriter();
    await act(() => setStepCompleteTo('review'));
    expect(
      savedStepComplete().completed.map((s: { stepid: string }) => s.stepid)
    ).toEqual(['rec', 'check', 'review']);
  });

  it('does not complete a blocked step', async () => {
    const { setStepCompleteTo } = renderWriter((id) => id === 'check');
    await act(() => setStepCompleteTo('review'));
    expect(savedStepComplete().completed).toEqual([
      { stepid: 'rec', complete: true, name: 'Record' },
      { stepid: 'review', complete: true, name: 'Review' },
    ]);
  });

  it('keeps a blocked step that was already complete', async () => {
    const check = { stepid: 'check', complete: true, name: 'ConsultantCheck' };
    mockPassageStepComplete = JSON.stringify({ completed: [check] });
    const { setStepCompleteTo } = renderWriter((id) => id === 'check');
    await act(() => setStepCompleteTo('review'));
    expect(savedStepComplete().completed).toContainEqual(check);
  });

  it('keeps other stepComplete keys such as approvals', async () => {
    mockPassageStepComplete = JSON.stringify({
      completed: [],
      approved: ['vernacular'],
      approvedVersion: 2,
    });
    const { setStepCompleteTo } = renderWriter();
    await act(() => setStepCompleteTo('rec'));
    expect(savedStepComplete()).toMatchObject({
      approved: ['vernacular'],
      approvedVersion: 2,
    });
  });
});
