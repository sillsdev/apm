import { useState } from 'react';
import { useGetGlobal } from '../../context/useGlobal';
import { findRecords } from '../../crud/tryFindRecord';
import { hasOfflineEdits } from '../../crud/hasOfflineEdits';

/**
 * TT-7693: going online sends offline transcription and passage edits, which
 * replace web edits to the same records. That isn't prevented (editing in both
 * places isn't supported), so it is announced when there is offline work.
 */
export const useGoOnlineWarning = (switchCloudMode: () => void) => {
  const getGlobal = useGetGlobal();
  const [open, setOpen] = useState(false);

  const request = () => {
    const memory = getGlobal('memory');
    const warn =
      getGlobal('offline') &&
      hasOfflineEdits(findRecords(memory, 'offlineproject'), [
        ...findRecords(memory, 'passage'),
        ...findRecords(memory, 'mediafile'),
      ]);
    if (warn) setOpen(true);
    else switchCloudMode();
  };
  const confirm = () => {
    setOpen(false);
    switchCloudMode();
  };
  const cancel = () => setOpen(false);

  return { open, request, confirm, cancel };
};
