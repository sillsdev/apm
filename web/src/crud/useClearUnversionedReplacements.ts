import { useGlobal } from '../context/useGlobal';
import { infoMsg } from '../utils/infoMsg';
import { logError, Severity } from '../utils/logErrorService';
import { toError } from '../utils/toError';
import { useInfillingTaskSave } from './infillingTask';
import { related } from './related';
import { findRecords } from './tryFindRecord';
import { useDeleteUnversionedReplacements } from './useDeleteUnversionedReplacements';
import { useDiscardUnversionedRendering } from './useDiscardUnversionedRendering';

/**
 * Returns a method that clears a passage's unversioned rendering and
 * replacements. The recordings stay under Previous Replacements.
 */
export const useClearUnversionedReplacements = () => {
  const [memory] = useGlobal('memory');
  const [errorReporter] = useGlobal('errorReporter');
  const saveInfillingTask = useInfillingTaskSave();
  const discardUnversionedRendering = useDiscardUnversionedRendering();
  const deleteUnversionedReplacements = useDeleteUnversionedReplacements();

  return async (passageId: string) => {
    const versions = findRecords(memory, 'mediafile').filter(
      (m) => related(m, 'passage') === passageId
    );
    try {
      // The replacements go last, so stopping partway can't leave a rendering
      // or render job without the replacements it was made from.
      for (const { id } of versions) await saveInfillingTask(id, undefined);
      await discardUnversionedRendering(passageId);
      await deleteUnversionedReplacements(passageId, true);
    } catch (err) {
      logError(
        Severity.error,
        errorReporter,
        infoMsg(toError(err), 'clear unversioned replacements failed')
      );
    }
  };
};
