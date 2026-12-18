import { useGlobal } from '../context/useGlobal';
import { useSnackBar } from '../hoc/SnackBar';
import { logError, Severity } from './logErrorService';

/** Logs an error and shows its message to the user. */
export const useReportError = () => {
  const [errorReporter] = useGlobal('errorReporter');
  const { showMessage } = useSnackBar();
  return (err: unknown) => {
    logError(Severity.error, errorReporter, err as Error);
    showMessage((err as Error).message);
  };
};
