import { useContext, useEffect, useRef, useState } from 'react';
import { TokenContext } from '../../context/TokenProvider';
import { useGlobal } from '../../context/useGlobal';
import { related } from '../../crud/related';
import { findRecords } from '../../crud/tryFindRecord';
import { projectsReferenceTextChapters } from './projectsReferenceTextChapters';
import { saveChapters } from './referenceTextChapters';

/**
 * Saves the Reference Text chapters of the offline available projects on
 * this device, then calls `onDone`. Cancelling stops saving but still calls it.
 */
export const useSaveOfflineReferenceTexts = (onDone: () => void) => {
  const [memory] = useGlobal('memory');
  const token = useContext(TokenContext).state.accessToken;
  const [total, setTotal] = useState(0);
  const [tried, setTried] = useState(0);
  const userCancelled = useRef(false);

  useEffect(() => {
    let unmounted = false;
    const projectIds = findRecords(memory, 'offlineproject')
      .filter((op) => op.attributes?.offlineAvailable)
      .map((op) => related(op, 'project') as string);
    const chapters = projectsReferenceTextChapters(memory, projectIds);
    setTotal(chapters.length);
    void saveChapters(
      chapters,
      token,
      (n) => {
        if (!unmounted) setTried(n);
      },
      () => unmounted || userCancelled.current
    ).then(() => {
      if (!unmounted) onDone();
    }); // saveChapters logs its own failures
    return () => {
      unmounted = true;
    };
    // Saves once, for the projects offline when going offline started
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    total,
    tried,
    cancel: () => {
      userCancelled.current = true;
    },
  };
};
