import { useContext, useState } from 'react';
import { UnsavedContext } from '../context/UnsavedContext';

/**
 * One owner for "is the title recorder saving?" so the dialog and its tabs agree.
 * MediaRecord clears the save request before the take is attached to the title,
 * so the lock also covers that attach (TT-5532).
 */
export const useTitleRecorderLock = (recToolId: string) => {
  const { saveRequested } = useContext(UnsavedContext).state;
  const [attachingTitle, setAttachingTitle] = useState(false);
  return {
    saving: saveRequested(recToolId) || attachingTitle,
    setAttachingTitle,
  };
};
