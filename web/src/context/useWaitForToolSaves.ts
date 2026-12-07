import { useContext } from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import { UnsavedContext } from './UnsavedContext';
import { IMainStrings } from '../model';
import { mainSelector } from '../selector';
import { waitForIt } from '../utils/waitForIt';

// One-second retries; as long as PassageDetailRecord's, since uploads are slow.
const SaveWait = 500;

/**
 * Asks open tools (such as recordings) to save, then waits for them.
 * Rejects with a localized message if a save failed or timed out, so the
 * caller does not commit without their media.
 * With toolIds, saves and waits for only those tools, leaving the rest of
 * the page's unsaved work alone.
 */
export const useWaitForToolSaves = (toolIds?: string[]) => {
  const { startSave, waitForSave, isChanged, saveError } =
    useContext(UnsavedContext).state;
  const t: IMainStrings = useSelector(mainSelector, shallowEqual);
  return async () => {
    if (toolIds) {
      const ids = toolIds.filter(isChanged);
      ids.forEach((id) => startSave(id));
      try {
        await waitForIt(
          'tool saves',
          () => ids.every((id) => !isChanged(id) || saveError(id)),
          () => false,
          SaveWait
        );
      } catch {
        throw new Error(t.saveTimedOut);
      }
      const error = ids.map(saveError).find(Boolean);
      if (error) throw new Error(error);
      return;
    }
    startSave();
    // wait a beat for the save to register
    await new Promise((resolve) => setTimeout(resolve, 100));
    // waitForSave, not anySaving: a failed save clears its busy flag.
    await waitForSave(undefined, SaveWait);
  };
};
