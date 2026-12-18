import { act, renderHook } from '@testing-library/react';

const mockElectron = { value: true };
jest.mock('../../../api-variable', () => ({
  get isElectron() {
    return mockElectron.value;
  },
}));

import { useGoOfflineStages } from './useGoOfflineStages';

const setup = () => {
  let done = false;
  const downDone = jest.fn(() => {
    done = true;
  });
  const { result } = renderHook(() =>
    useGoOfflineStages({ downDone, isDone: () => done })
  );
  return { result, downDone };
};

beforeEach(() => {
  mockElectron.value = true;
});

describe('useGoOfflineStages', () => {
  it('saves Reference Texts once the media download finishes, then finishes', () => {
    const { result, downDone } = setup();
    act(() => result.current.handleMediaDownloaded());
    expect(result.current.savingTexts).toBe(true);
    expect(downDone).not.toHaveBeenCalled();
    act(() => result.current.handleTextsSaved());
    expect(result.current.savingTexts).toBe(false);
    expect(downDone).toHaveBeenCalledWith();
  });

  it('stays online without saving when the media download is cancelled', () => {
    const { result, downDone } = setup();
    act(() => result.current.handleMediaDownloaded(true));
    expect(downDone).toHaveBeenCalledWith(true);
    expect(result.current.savingTexts).toBe(false);
  });

  it('ignores a media download that finishes after Cancel', () => {
    const { result, downDone } = setup();
    act(() => result.current.handleMediaDownloaded(true));
    act(() => result.current.handleMediaDownloaded());
    expect(result.current.savingTexts).toBe(false);
    expect(downDone).toHaveBeenCalledTimes(1);
  });

  it('finishes at once on the web, which keeps no offline files', () => {
    mockElectron.value = false;
    const { result, downDone } = setup();
    act(() => result.current.handleMediaDownloaded());
    expect(result.current.savingTexts).toBe(false);
    expect(downDone).toHaveBeenCalledWith(undefined);
  });
});
