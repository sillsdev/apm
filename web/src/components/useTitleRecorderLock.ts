import { useContext } from 'react';
import { UnsavedContext } from '../context/UnsavedContext';

/** One owner for "is the title recorder saving?" so the dialog and its tabs agree (TT-5532). */
export const useTitleRecorderLock = (recToolId: string) => {
  const { saveRequested } = useContext(UnsavedContext).state;
  return { saving: saveRequested(recToolId) };
};
