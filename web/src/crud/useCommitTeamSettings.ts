import { ITeamDialog } from '../components/Team/TeamDialog';
import { useBible } from './useBible';
import { TeamContext } from '../context/TeamContext';
import { useContext } from 'react';

export const useCommitTeamSettings = () => {
  const { saveBible } = useBible();
  const ctx = useContext(TeamContext);
  const { teamUpdate, resetProjectPermissions } = ctx?.state ?? {};

  return async (values: ITeamDialog, cb?: (id: string) => Promise<void>) => {
    await saveBible(values, values.team.id);

    if (typeof teamUpdate === 'function') {
      teamUpdate(values.team);
    }
    if (values.resetProjectPermissions)
      await resetProjectPermissions(values.team.id);
    cb && (await cb(values.team.id));
  };
};
