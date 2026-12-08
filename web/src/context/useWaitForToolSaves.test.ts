import { act, renderHook } from '@testing-library/react';

const mockStartSave = jest.fn();
const mockWaitForSave = jest.fn();
// Tool id -> save error ('' while saving or changed); absent when saved.
let mockTools: Record<string, string>;

jest.mock('react-redux', () => ({
  useSelector: () => ({ saveTimedOut: 'Save timed out' }),
  shallowEqual: jest.fn(),
}));
jest.mock('../selector', () => ({ mainSelector: jest.fn() }));
jest.mock('react', () => ({
  ...jest.requireActual('react'),
  useContext: () => ({
    state: {
      // A failed save clears its startSave flag, so nothing looks busy.
      anySaving: () => false,
      startSave: mockStartSave,
      waitForSave: mockWaitForSave,
      isChanged: (id: string) => id in mockTools,
      saveError: (id: string) => mockTools[id] ?? '',
    },
  }),
}));

import { useWaitForAllSaves, useWaitForToolSaves } from './useWaitForToolSaves';

beforeEach(() => {
  mockStartSave.mockReset();
  mockWaitForSave.mockReset().mockResolvedValue(undefined);
  mockTools = {};
});

describe('useWaitForAllSaves', () => {
  const wait = () => renderHook(() => useWaitForAllSaves()).result.current();

  it('asks tools to save, then waits for them', async () => {
    await wait();
    expect(mockStartSave).toHaveBeenCalled();
    expect(mockWaitForSave).toHaveBeenCalledWith(undefined, 500);
  });

  it('rejects with the reported error when a tool save fails', async () => {
    mockWaitForSave.mockRejectedValue(new Error('Recording failed to save'));
    await expect(wait()).rejects.toThrow('Recording failed to save');
  });
});

describe('useWaitForToolSaves (TT-7924)', () => {
  const wait = (toolIds: string[]) =>
    renderHook(() => useWaitForToolSaves(toolIds)).result.current();
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('saves only the given tools that changed, not the rest of the page', async () => {
    mockTools = { mine: '', sheet: '' };
    let done = false;
    void wait(['mine', 'unchanged']).then(() => (done = true));
    expect(mockStartSave).toHaveBeenCalledTimes(1);
    expect(mockStartSave).toHaveBeenCalledWith('mine');
    delete mockTools.mine;
    await act(() => jest.advanceTimersByTimeAsync(1_000));
    expect(done).toBe(true);
    expect(mockWaitForSave).not.toHaveBeenCalled();
  });

  it('rejects with the error a given tool reports', async () => {
    mockTools = { mine: '' };
    let error: Error | undefined;
    wait(['mine']).catch((e: Error) => (error = e));
    mockTools.mine = 'Upload failed';
    await act(() => jest.advanceTimersByTimeAsync(1_000));
    expect(error?.message).toBe('Upload failed');
  });
});
