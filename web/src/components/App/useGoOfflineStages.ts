import { useState } from 'react';
import { isElectron } from '../../../api-variable';

interface Options {
  /** Finishes going offline, or staying online when cancelled. */
  downDone: (cancel?: boolean) => void;
  /** Whether downDone already ran; a media download can still report after Cancel. */
  isDone: () => boolean;
}

/** After the media download, saves Reference Text passages, then finishes going offline. */
export const useGoOfflineStages = ({ downDone, isDone }: Options) => {
  const [savingTexts, setSavingTexts] = useState(false);

  const handleMediaDownloaded = (cancel?: boolean) => {
    if (isDone()) return;
    if (cancel || !isElectron) downDone(cancel);
    else setSavingTexts(true);
  };

  const handleTextsSaved = () => {
    setSavingTexts(false);
    downDone();
  };

  return { savingTexts, handleMediaDownloaded, handleTextsSaved };
};
