import { useContext } from 'react';
import { UnsavedContext } from './UnsavedContext';

/**
 * Asks open tools (such as recordings) to save, then waits up to 10s for them.
 * Rejects with a localized message if a save failed or timed out, so the
 * caller does not commit without their media.
 */
export const useWaitForToolSaves = () => {
  const { startSave, waitForSave } = useContext(UnsavedContext).state;
  return async () => {
    startSave();
    // wait a beat for the save to register
    await new Promise((resolve) => setTimeout(resolve, 100));
    // waitForSave, not anySaving: a failed save clears its busy flag.
    await waitForSave(undefined, 10); // retries, one second each
  };
};
