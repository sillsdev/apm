import { useContext } from 'react';
import { act, render } from '@testing-library/react';

const mockGlobals: Record<string, unknown> = {};
const mockShowMessage = jest.fn();
const mockStrings = {
  leaveUnsavedChanges: 'Leave unsaved?',
  saveTimedOut: 'Timed out',
};

jest.mock('./useGlobal', () => ({
  useGlobal: (key: string) => [
    mockGlobals[key],
    (value: unknown) => {
      mockGlobals[key] = value;
    },
  ],
  useGetGlobal: () => (key: string) => mockGlobals[key],
}));
jest.mock('react-redux', () => ({
  useSelector: () => mockStrings,
  shallowEqual: jest.fn(),
}));
jest.mock('../selector', () => ({
  mainSelector: jest.fn(),
  sharedSelector: jest.fn(),
}));
jest.mock('../hoc/SnackBar', () => ({
  useSnackBar: () => ({ showMessage: mockShowMessage }),
}));
jest.mock('../components/AlertDialog', () => ({
  __esModule: true,
  default: () => null,
}));
// The real wait checks once a second; this one yields between checks so a
// test can finish the tool's save while leavePage waits.
jest.mock('../utils/waitForIt', () => ({
  waitForIt: async (_label: string, testIt: () => boolean) => {
    for (let i = 0; i < 10; i += 1) {
      if (testIt()) return;
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    throw new Error('waitForIt failed');
  },
}));

import {
  type ICtxState,
  UnsavedContext,
  UnsavedProvider,
} from './UnsavedContext';

const confirmSpy = jest.spyOn(window, 'confirm');

let unsaved: ICtxState;
function CaptureUnsavedState() {
  unsaved = useContext(UnsavedContext).state;
  return null;
}

const recordToolId = 'RecordTool';

describe('UnsavedContext leavePage', () => {
  const leave = jest.fn();
  const askToSaveOtherTools = jest.fn();

  beforeEach(() => {
    for (const key of Object.keys(mockGlobals)) delete mockGlobals[key];
    mockGlobals.connected = true;
    mockGlobals.offline = false;
    render(
      <UnsavedProvider>
        <CaptureUnsavedState />
      </UnsavedProvider>
    );
  });

  const runLeavePage = async () => {
    let left: boolean | undefined;
    await act(async () => {
      left = await unsaved.leavePage(leave, askToSaveOtherTools);
    });
    return left;
  };

  /** Start leaving, then finish the Record tool's save as the tool would. */
  const runLeavePageWhileSaving = async (saveError?: string) => {
    let leaving: Promise<boolean> | undefined;
    act(() => {
      leaving = unsaved.leavePage(leave, askToSaveOtherTools);
    });
    expect(unsaved.saveRequested(recordToolId)).toBe(true);
    act(() => unsaved.saveCompleted(recordToolId, saveError));
    let left: boolean | undefined;
    await act(async () => {
      left = await leaving;
    });
    return left;
  };

  it('leaves at once when no tool is unsaved or saves on leave', async () => {
    expect(await runLeavePage()).toBe(true);
    expect(leave).toHaveBeenCalledTimes(1);
    expect(askToSaveOtherTools).not.toHaveBeenCalled();
  });

  it("asks with the caller's dialog when another tool has unsaved changes", async () => {
    act(() => unsaved.toolChanged('OtherTool'));

    expect(await runLeavePage()).toBe(true);
    expect(askToSaveOtherTools).toHaveBeenCalledTimes(1);
    expect(leave).not.toHaveBeenCalled();
  });

  it('saves a save-on-leave tool without asking, then leaves', async () => {
    unsaved.setSaveOnLeave(recordToolId, true);

    expect(await runLeavePageWhileSaving()).toBe(true);
    expect(leave).toHaveBeenCalledTimes(1);
    expect(askToSaveOtherTools).not.toHaveBeenCalled();
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it('saves a save-on-leave tool without asking even when it has unsaved changes', async () => {
    act(() => unsaved.toolChanged(recordToolId));
    unsaved.setSaveOnLeave(recordToolId, true);

    expect(await runLeavePageWhileSaving()).toBe(true);
    expect(leave).toHaveBeenCalledTimes(1);
    expect(askToSaveOtherTools).not.toHaveBeenCalled();
  });

  it('shows the failure and stays when the save fails', async () => {
    unsaved.setSaveOnLeave(recordToolId, true);

    expect(await runLeavePageWhileSaving('Save Failed')).toBe(false);
    expect(leave).not.toHaveBeenCalled();
    expect(mockShowMessage).toHaveBeenCalledWith(
      expect.stringContaining('Save Failed')
    );
  });

  it('does not save a tool once it no longer saves on leave', async () => {
    unsaved.setSaveOnLeave(recordToolId, true);
    unsaved.setSaveOnLeave(recordToolId, false);

    expect(unsaved.anyToolSavesOnLeave()).toBe(false);
    expect(await runLeavePage()).toBe(true);
    expect(unsaved.saveRequested(recordToolId)).toBe(false);
  });

  it('asks to leave without saving once the browser goes offline, before the app notices', async () => {
    const onLineSpy = jest
      .spyOn(navigator, 'onLine', 'get')
      .mockReturnValue(false);
    act(() => unsaved.toolChanged(recordToolId));
    unsaved.setSaveOnLeave(recordToolId, true);
    confirmSpy.mockReturnValue(false);

    expect(await runLeavePage()).toBe(false);
    expect(confirmSpy).toHaveBeenCalledWith('Leave unsaved?');
    expect(unsaved.saveRequested(recordToolId)).toBe(false);
    onLineSpy.mockRestore();
  });

  describe('during network loss', () => {
    beforeEach(() => {
      mockGlobals.connected = false;
      act(() => unsaved.toolChanged(recordToolId));
      unsaved.setSaveOnLeave(recordToolId, true);
    });

    it('leaves without saving when the user confirms', async () => {
      confirmSpy.mockReturnValue(true);

      expect(await runLeavePage()).toBe(true);
      expect(confirmSpy).toHaveBeenCalledWith('Leave unsaved?');
      expect(leave).toHaveBeenCalledTimes(1);
      expect(unsaved.saveRequested(recordToolId)).toBe(false);
      expect(unsaved.anyToolSavesOnLeave()).toBe(false);
    });

    it('stays when the user cancels', async () => {
      confirmSpy.mockReturnValue(false);

      expect(await runLeavePage()).toBe(false);
      expect(leave).not.toHaveBeenCalled();
      expect(askToSaveOtherTools).not.toHaveBeenCalled();
    });

    it('saves without asking in Work Offline mode', async () => {
      mockGlobals.offline = true;

      expect(await runLeavePageWhileSaving()).toBe(true);
      expect(confirmSpy).not.toHaveBeenCalled();
      expect(leave).toHaveBeenCalledTimes(1);
    });
  });
});

describe('UnsavedContext while a tool blocks leaving (TT-7972)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    for (const key of Object.keys(mockGlobals)) delete mockGlobals[key];
    render(
      <UnsavedProvider>
        <CaptureUnsavedState />
      </UnsavedProvider>
    );
  });
  afterEach(() => jest.useRealTimers());

  const runTimers = () => act(() => jest.runAllTimersAsync());

  it('does not leave until no tool blocks it, then leaves', async () => {
    const leave = jest.fn();
    act(() => {
      unsaved.setLeaveBlocked(recordToolId, true);
      unsaved.setLeaveBlocked('OtherTool', true);
    });
    act(() => unsaved.setLeaveBlocked('OtherTool', false));
    expect(unsaved.leaveBlocked).toBe(true);

    unsaved.checkSavedFn(leave);
    await runTimers();
    expect(leave).not.toHaveBeenCalled();

    // An automatic logout asked mid-take still happens once the take ends.
    act(() => unsaved.setLeaveBlocked(recordToolId, false));
    expect(unsaved.leaveBlocked).toBe(false);
    await runTimers();
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it('leaves the latest way asked while blocked, once', async () => {
    const goHome = jest.fn();
    const logout = jest.fn();
    act(() => unsaved.setLeaveBlocked(recordToolId, true));

    unsaved.checkSavedFn(goHome);
    unsaved.checkSavedFn(logout);
    await runTimers();
    act(() => unsaved.setLeaveBlocked(recordToolId, false));
    await runTimers();
    act(() => {
      unsaved.setLeaveBlocked(recordToolId, true);
      unsaved.setLeaveBlocked(recordToolId, false);
    });
    await runTimers();

    expect(goHome).not.toHaveBeenCalled();
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('does not leave when a take starts while waiting for the app to be idle', async () => {
    const leave = jest.fn();
    mockGlobals.remoteBusy = true;
    unsaved.checkSavedFn(leave);

    act(() => unsaved.setLeaveBlocked(recordToolId, true));
    mockGlobals.remoteBusy = false;
    await runTimers();
    expect(leave).not.toHaveBeenCalled();

    act(() => unsaved.setLeaveBlocked(recordToolId, false));
    await runTimers();
    expect(leave).toHaveBeenCalledTimes(1);
  });
});
