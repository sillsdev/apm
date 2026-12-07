import { renderHook } from '@testing-library/react';

const mockStartSave = jest.fn();
const mockWaitForSave = jest.fn();

jest.mock('react', () => ({
  ...jest.requireActual('react'),
  useContext: () => ({
    state: {
      // A failed save clears its startSave flag, so nothing looks busy.
      anySaving: () => false,
      startSave: mockStartSave,
      waitForSave: mockWaitForSave,
    },
  }),
}));

import { useWaitForToolSaves } from './useWaitForToolSaves';

describe('useWaitForToolSaves', () => {
  beforeEach(() => {
    mockStartSave.mockReset();
    mockWaitForSave.mockReset().mockResolvedValue(undefined);
  });

  const wait = () => renderHook(() => useWaitForToolSaves()).result.current();

  it('asks tools to save, then waits up to 10 seconds for them', async () => {
    await wait();
    expect(mockStartSave).toHaveBeenCalled();
    expect(mockWaitForSave).toHaveBeenCalledWith(undefined, 10);
  });

  it('rejects with the reported error when a tool save fails', async () => {
    mockWaitForSave.mockRejectedValue(new Error('Recording failed to save'));
    await expect(wait()).rejects.toThrow('Recording failed to save');
  });
});
