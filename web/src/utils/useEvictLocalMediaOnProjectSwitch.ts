/** Web: on opening a project, evict every other project's Cloud-backed Local
 * Media Blobs (ADR 0017). Never touches Upload Pending. */

import { useEffect } from 'react';
import { isElectron } from '../../api-variable';
import { useGlobal } from '../context/useGlobal';
import bugsnagClient from '../auth/bugsnagClient';
import { logError, Severity } from './logErrorService';
import { evictCloudBackedLocalMediaExcept } from './evictLocalMediaBlobs';

export const useEvictLocalMediaOnProjectSwitch = (): void => {
  const [project] = useGlobal('project');

  useEffect(() => {
    // Keyed on the project opened, not the one left: going home sets project
    // to '' first, and after a reload there is no previous project.
    if (isElectron || !project) return;
    void evictCloudBackedLocalMediaExcept(project).catch((err: unknown) => {
      logError(
        Severity.error,
        bugsnagClient,
        `evictCloudBackedLocalMediaExcept(${project}): ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    });
  }, [project]);
};
