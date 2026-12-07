import { act, renderHook } from '@testing-library/react';

jest.mock('react', () => ({
  ...jest.requireActual('react'),
  useContext: () => ({
    state: { anySaving: () => true, startSave: jest.fn() },
  }),
}));

import { useWaitForToolSaves } from './useWaitForToolSaves';

describe('useWaitForToolSaves', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('rejects about 10 seconds after a tool that never finishes saving', async () => {
    const wait = renderHook(() => useWaitForToolSaves()).result.current;
    let failed = false;
    wait().catch(() => (failed = true));
    await act(() => jest.advanceTimersByTimeAsync(11_000));
    expect(failed).toBe(true);
  });
});
