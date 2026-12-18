/* eslint-disable @typescript-eslint/no-unused-vars */
import React, { PropsWithChildren, useEffect, useRef, useState } from 'react';
// see: https://upmostly.com/tutorials/how-to-use-the-usecontext-hook-in-react
import { useGetGlobal, useGlobal } from '../context/useGlobal';
import { IMainStrings, ISharedStrings } from '../model';
import { waitForIt } from '../utils/waitForIt';
import { errorMessage } from '../utils/toError';
import { useSnackBar } from '../hoc/SnackBar';
import Confirm from '../components/AlertDialog';
import { shallowEqual, useSelector } from 'react-redux';
import { mainSelector, sharedSelector } from '../selector';

/** Seconds to wait for a tool's save-on-leave before giving up. Long enough
 *  for a slow upload of a long recording. */
const SaveOnLeaveTimeoutSeconds = 400;

export interface IRowData {}

export interface SaveInfo {
  startSave: boolean;
  clearChanged: boolean;
  saveError: string;
}
export interface IIndexableSaveInfo<SaveInfo> {
  [key: string]: SaveInfo;
}

const initState = {
  checkSavedFn: (method: () => void) => {
    return;
  },
  handleSaveConfirmed: () => {},
  handleSaveRefused: () => {},
  toolChanged: (toolId: string, changed?: boolean, toolErr?: string) => {},
  startSave: (toolId?: string) => {},
  startClear: (tooldId?: string) => {},
  saveCompleted: (toolId: string, saveErr?: string) => {},
  clearCompleted: (toolId: string) => {},
  waitForSave: async (
    resolvedMethod: (() => any) | undefined,
    waitCount: number
  ) => {},
  /** Drop all pending tool change/save flags (e.g. discard / unmounted tools). */
  forceClearPending: () => {},
  /** Mark a tool to be saved, without asking, when the user leaves the page. */
  setSaveOnLeave: (toolId: string, saveOnLeave: boolean) => {},
  anyToolSavesOnLeave: () => false,
  /** Keep the user on the page while a tool is mid-recording. */
  setLeaveBlocked: (toolId: string, blocked: boolean) => {},
  leaveBlocked: false,
  /** Live `leaveBlocked`, for callbacks made in an earlier render. */
  isLeaveBlocked: () => false,
  /** See leavePage in UnsavedProvider. */
  leavePage: async (
    leave: () => any,
    askToSaveOtherTools: () => void
  ): Promise<boolean> => false,
  anySaving: (butMyTooId?: string) => false,
  saveRequested: (toolId: string) => false,
  clearRequested: (toolId: string) => false,
  isChanged: (toolId: string) => false,
  /** The error a tool reported for its last save, or ''. */
  saveError: (toolId: string) => '',
  toolsChanged: {} as IIndexableSaveInfo<SaveInfo>,
};

export type ICtxState = typeof initState;

interface IContext {
  state: ICtxState;
  setState: React.Dispatch<React.SetStateAction<ICtxState>>;
}

const UnsavedContext = React.createContext({
  state: initState as ICtxState,
  setState: () => {},
} as IContext);

const UnsavedProvider = (props: PropsWithChildren) => {
  const t: IMainStrings = useSelector(mainSelector, shallowEqual);
  const ts: ISharedStrings = useSelector(sharedSelector, shallowEqual);
  const [, setBusy] = useGlobal('remoteBusy');
  const [alertOpen, setAlertOpen] = useGlobal('alertOpen'); //global because planSheet checks it //verified this is not used in a function 2/18/25
  const saveConfirm = React.useRef<(() => any) | undefined>(undefined);
  const { showMessage } = useSnackBar();
  const [state, setState] = useState({
    ...initState,
  });
  const saveErr = useRef<string | undefined>(undefined);
  const [saveResult, setSaveResult] = useGlobal('saveResult'); //verified this is not used in a function 2/18/25
  const [, setChangedx] = useGlobal('changed');
  const changedRef = useRef(false);
  const [toolsChanged, setToolsChanged] = useState<
    IIndexableSaveInfo<SaveInfo>
  >({});
  const [, setComplete] = useGlobal('progress');
  const toolsChangedRef = useRef<IIndexableSaveInfo<SaveInfo>>({});
  // Tools saved without asking when the user leaves. Kept apart from
  // toolsChangedRef, because a tool in that list counts as unsaved.
  const saveOnLeaveRef = useRef(new Set<string>());
  const leaveBlockersRef = useRef(new Set<string>());
  const [leaveBlocked, setLeaveBlockedx] = useState(false);
  // The latest checkSavedFn refused while blocked, run once the block clears.
  const leaveWhenUnblockedRef = useRef<(() => any) | undefined>(undefined);
  const getGlobal = useGetGlobal();
  const setChanged = (c: boolean) => {
    setChangedx(c);
    changedRef.current = c;
  };
  useEffect(() => {
    saveErr.current = saveResult;
  }, [saveResult]);

  const startSave = (id?: string) => {
    let setit = false;
    if (id) {
      if (!toolsChangedRef.current[id]?.startSave) {
        toolsChangedRef.current[id] = {
          startSave: true,
          clearChanged: false,
          saveError: '',
        };
        setit = true;
      }
    } else {
      //start them all
      Object.keys(toolsChangedRef.current).forEach((id) => {
        if (!toolsChangedRef.current[id]?.startSave) {
          setit = true;
          toolsChangedRef.current[id] = {
            startSave: true,
            clearChanged: false,
            saveError: '',
          };
        }
      });
    }
    if (setit) {
      setBusy(Object.keys(toolsChangedRef.current).length > 0);
      setToolsChanged({ ...toolsChangedRef.current });
      saveErr.current = '';
      setSaveResult('');
    }
  };
  const startClear = (id?: string) => {
    let setit = false;
    if (id) {
      if (
        toolsChangedRef.current[id] &&
        !toolsChangedRef.current[id].clearChanged
      ) {
        toolsChangedRef.current[id] = {
          startSave: false,
          clearChanged: true,
          saveError: '',
        };
        setit = true;
      }
    } else {
      //start them all
      Object.keys(toolsChangedRef.current).forEach((id) => {
        if (!toolsChangedRef.current[id]?.clearChanged) {
          setit = true;
          toolsChangedRef.current[id] = {
            startSave: false,
            clearChanged: true,
            saveError: '',
          };
        }
      });
    }
    if (setit) {
      setBusy(Object.keys(toolsChangedRef.current).length > 0);
      setToolsChanged({ ...toolsChangedRef.current });
      saveErr.current = '';
      setSaveResult('');
    }
  };

  const allSaveCompleted = () => {
    if (!saveErr.current && changedRef.current) {
      setChanged(false);
    } /* else //there was an error {
      Object.keys(toolsChanged).forEach((id) =>
        console.log(id, toolsChanged[id])
      );
    } */
    setComplete(0);
    setSaveResult(saveErr.current);
    saveErr.current = '';
  };

  const forceClearPending = () => {
    saveOnLeaveRef.current.clear();
    if (Object.keys(toolsChangedRef.current).length === 0) return;
    toolsChangedRef.current = {};
    setToolsChanged({});
    setChanged(false);
    setBusy(false);
    setComplete(0);
    saveErr.current = '';
    setSaveResult('');
  };

  /** The latest save result, not the one from this render. */
  const liveSaveResult = () =>
    (getGlobal('saveResult') as string | undefined) || '';

  const SaveComplete = () =>
    Object.keys(toolsChangedRef.current).length === 0 || completeWithErrors();

  const saveCompleted = (toolId: string, saveErr?: string) => {
    toolChanged(toolId, false, saveErr);
    if (SaveComplete()) setBusy(false);
  };
  const clearCompleted = (toolId: string) => {
    saveCompleted(toolId);
  };
  // check for any saving except myToolId (if provided)
  const anySaving = (myToolId?: string) => {
    const reducer = (prev: string, id: string) => {
      return (
        prev ||
        (id !== myToolId && toolsChangedRef.current[id]?.startSave ? 'yes' : '')
      );
    };
    const saving = Object.keys(toolsChangedRef.current).reduce(reducer, '');
    return Boolean(saving);
  };
  const completeWithErrors = () => {
    let allErrors = true;
    Object.keys(toolsChangedRef.current).forEach((id) => {
      if (!toolsChangedRef.current[id]?.saveError) allErrors = false;
    });
    return allErrors;
  };
  const saveRequested = (toolId: string) => {
    return toolsChangedRef.current[toolId]?.startSave || false;
  };
  const clearRequested = (toolId: string) => {
    return toolsChangedRef.current[toolId]?.clearChanged || false;
  };
  const saveError = (toolId: string) =>
    toolsChangedRef.current[toolId]?.saveError || '';
  const isChanged = (toolId: string) => {
    return (
      toolsChangedRef.current[toolId] !== undefined &&
      !toolsChangedRef.current[toolId].clearChanged
    );
  };
  const toolChanged = (
    toolId: string,
    toolchanged: boolean = true,
    toolErr: string = ''
  ) => {
    let setit = false;
    if (toolchanged) {
      if (toolsChangedRef.current[toolId] === undefined) {
        toolsChangedRef.current[toolId] = {
          startSave: false,
          clearChanged: false,
          saveError: '',
        };
        setit = true;
      }
    } else {
      if (toolErr) {
        saveErr.current = `${toolErr};${saveErr.current}`;
        toolsChangedRef.current[toolId] = {
          startSave: false,
          clearChanged: false,
          saveError: saveErr.current,
        };
        setit = true;
      } else if (toolsChangedRef.current[toolId]) {
        delete toolsChangedRef.current[toolId];
        setit = true;
      }
    }
    if (setit) {
      setToolsChanged({ ...toolsChangedRef.current });
      const anyChanged = Object.keys(toolsChangedRef.current).length > 0;
      if (changedRef.current !== anyChanged) {
        setChanged(anyChanged);
      }
      if (!anyChanged || completeWithErrors()) {
        allSaveCompleted();
      }
    }
  };

  const waitForSave = async (
    resolvedMethod: undefined | (() => any),
    waitCount: number
  ): Promise<any> => {
    try {
      await waitForIt('Save', SaveComplete, () => false, waitCount);
    } catch {
      // Callers show this message to the user, so it must be localized.
      throw new Error(liveSaveResult() || t.saveTimedOut);
    }
    // A save that failed during the wait is only in the live global:
    // allSaveCompleted clears saveErr, and this closure's saveResult is from
    // the render the caller captured. Reading either would report success.
    const result = liveSaveResult();
    if (result) throw new Error(result);
    // Outside the try: errors from resolvedMethod keep their own message
    // instead of being reported as a save timeout.
    if (resolvedMethod) return resolvedMethod();
  };

  const setSaveOnLeave = (toolId: string, saveOnLeave: boolean) => {
    if (saveOnLeave) saveOnLeaveRef.current.add(toolId);
    else saveOnLeaveRef.current.delete(toolId);
  };

  const anyToolSavesOnLeave = () => saveOnLeaveRef.current.size > 0;

  const isLeaveBlocked = () => leaveBlockersRef.current.size > 0;

  const setLeaveBlocked = (toolId: string, blocked: boolean) => {
    if (blocked) leaveBlockersRef.current.add(toolId);
    else leaveBlockersRef.current.delete(toolId);
    setLeaveBlockedx(isLeaveBlocked());
    const method = leaveWhenUnblockedRef.current;
    if (isLeaveBlocked() || !method) return;
    leaveWhenUnblockedRef.current = undefined;
    checkSavedFn(method);
  };

  /** True when leaving must wait: `method` then runs once the block clears. */
  const deferWhileLeaveBlocked = (method: () => any) => {
    if (!isLeaveBlocked()) return false;
    leaveWhenUnblockedRef.current = method;
    return true;
  };

  /**
   * Leave the page by running `leave`, after saving every save-on-leave tool
   * without asking. During network loss, such a tool's unsaved changes can't
   * be saved, so the user confirms losing them instead. Unsaved changes in
   * other tools go to `askToSaveOtherTools`, the caller's own dialog.
   * Resolves false when the user stays on the page.
   */
  const leavePage = async (
    leave: () => any,
    askToSaveOtherTools: () => void
  ): Promise<boolean> => {
    const toolIdsToSave = [...saveOnLeaveRef.current];
    const networkLost =
      !getGlobal('offline') && (!getGlobal('connected') || !navigator.onLine);
    if (networkLost && toolIdsToSave.some(isChanged)) {
      if (!window.confirm(ts.leaveUnsavedChanges)) return false;
      startClear();
      forceClearPending();
      leave();
      return true;
    }
    const otherToolsUnsaved = Object.keys(toolsChangedRef.current).some(
      (toolId) => isChanged(toolId) && !toolIdsToSave.includes(toolId)
    );
    if (otherToolsUnsaved) {
      askToSaveOtherTools();
      return true;
    }
    if (toolIdsToSave.length === 0) {
      leave();
      return true;
    }
    toolIdsToSave.forEach(startSave);
    try {
      await waitForSave(leave, SaveOnLeaveTimeoutSeconds);
      return true;
    } catch (err) {
      showMessage(errorMessage(err));
      return false;
    }
  };

  const checkSavedFn = (method: () => any) => {
    if (deferWhileLeaveBlocked(method)) return;
    const timeout =
      getGlobal('remoteBusy') || getGlobal('importexportBusy') || anySaving()
        ? 200
        : 0;
    setTimeout(() => {
      waitForIt(
        'checkSavedFn',
        () =>
          !getGlobal('remoteBusy') &&
          !getGlobal('importexportBusy') &&
          !anySaving(),
        () => false,
        1000
      )
        .then(() => {
          // A take may have started during the wait.
          if (deferWhileLeaveBlocked(method)) return;
          return leavePage(method, () => {
            saveConfirm.current = method;
            setAlertOpen(true);
          });
        })
        .catch((err) => {
          showMessage(t.loadingTable);
        });
    }, timeout);
  };

  const handleSaveRefused = () => {
    const savedMethod = saveConfirm.current;
    saveConfirm.current = undefined;
    setAlertOpen(false);
    startClear();
    forceClearPending();
    finishConfirmed(savedMethod, 200);
  };

  const finishConfirmed = (
    savedMethod: undefined | (() => any),
    waitCount: number
  ) => {
    waitForSave(savedMethod, waitCount).catch((err) => {
      showMessage(err.message);
    });
  };

  const handleSaveConfirmed = () => {
    const savedMethod = saveConfirm.current;
    saveConfirm.current = undefined;
    showMessage(t.saving);
    startSave();
    setAlertOpen(false);
    finishConfirmed(savedMethod, 200);
  };

  return (
    <UnsavedContext.Provider
      value={{
        state: {
          ...state,
          checkSavedFn,
          handleSaveRefused,
          handleSaveConfirmed,
          startSave,
          startClear,
          saveCompleted,
          clearCompleted,
          waitForSave,
          forceClearPending,
          setSaveOnLeave,
          anyToolSavesOnLeave,
          setLeaveBlocked,
          leaveBlocked,
          isLeaveBlocked,
          leavePage,
          anySaving,
          toolChanged,
          saveRequested,
          clearRequested,
          isChanged,
          saveError,
          toolsChanged,
        },
        setState,
      }}
    >
      {props.children}
      {alertOpen && (
        <Confirm
          title={t.UnsavedData}
          text={t.saveFirst}
          yesResponse={handleSaveConfirmed}
          noResponse={handleSaveRefused}
        />
      )}
    </UnsavedContext.Provider>
  );
};
export { UnsavedContext, UnsavedProvider };
