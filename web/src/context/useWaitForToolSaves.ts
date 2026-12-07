import { useContext } from 'react';
import { UnsavedContext } from './UnsavedContext';
import { waitForIt } from '../utils/waitForIt';

/**
 * Asks open tools (such as recordings) to save, then waits up to 10s for them.
 * Rejects on timeout so the caller does not commit without their media.
 */
export const useWaitForToolSaves = () => {
  const { anySaving, startSave } = useContext(UnsavedContext).state;
  return async () => {
    startSave();
    // wait a beat for the save to register
    await new Promise((resolve) => setTimeout(resolve, 100));
    await waitForIt(
      'anySaving',
      () => !anySaving(),
      () => false,
      10 // retries, one second each
    );
  };
};
