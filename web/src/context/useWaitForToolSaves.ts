import { useContext } from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import { UnsavedContext } from './UnsavedContext';
import { IMainStrings } from '../model';
import { mainSelector } from '../selector';
import { waitForIt } from '../utils/waitForIt';

// Retries come once a second, so about 8 minutes: as long as
// PassageDetailRecord allows, since uploads are slow.
const SaveRetries = 500;
// Gives the tools time to see startSave before the wait checks them.
const SaveStartDelayMs = 100;

/**
 * Asks the given tools (such as recordings) to save, then waits for them,
 * leaving the rest of the page's unsaved work alone.
 * Rejects with a localized message if a save failed or timed out, so the
 * caller does not commit without their media.
 */
export const useWaitForToolSaves = (toolIds: string[]) => {
  const { startSave, isChanged, saveError } = useContext(UnsavedContext).state;
  const t: IMainStrings = useSelector(mainSelector, shallowEqual);
  return async () => {
    const ids = toolIds.filter(isChanged);
    ids.forEach((id) => startSave(id));
    try {
      await waitForIt(
        'tool saves',
        () => ids.every((id) => !isChanged(id) || saveError(id)),
        () => false,
        SaveRetries
      );
    } catch {
      throw new Error(t.saveTimedOut);
    }
    const error = ids.map(saveError).find(Boolean);
    if (error) throw new Error(error);
  };
};

/** Asks every changed tool to save, then waits; rejects if a save fails. */
export const useWaitForAllSaves = () => {
  const { startSave, waitForSave } = useContext(UnsavedContext).state;
  return async () => {
    startSave();
    await new Promise((resolve) => setTimeout(resolve, SaveStartDelayMs));
    // waitForSave, not anySaving: a failed save clears its busy flag.
    await waitForSave(undefined, SaveRetries);
  };
};
