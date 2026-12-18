import { useEffect, useState } from 'react';
import { useGlobal } from '../context/useGlobal';
import { useRole } from '../crud/useRole';
import { usePeerGroups } from '../components/Peers/usePeerGroups';
import { findRecord, related } from '../crud';
import { ProjectD } from '../model';
import { useOrbitData } from '../hoc/useOrbitData';

export const useProjectPermissions = (
  team?: string,
  proj?: string
): {
  canEditSheet: boolean;
  canPublish: boolean;
} => {
  const [canEditSheet, setCanEditSheet] = useState(false);
  const [canPublish, setCanPublish] = useState(false);
  const [memory] = useGlobal('memory');
  const [user] = useGlobal('user');
  const { userIsAdmin, userIsOrgAdmin } = useRole();
  const [isAdmin, setIsAdmin] = useState(false);
  const { myGroups } = usePeerGroups(team);
  const [project] = useGlobal('project'); //will be constant here
  const [projectRec, setProjectRec] = useState<ProjectD>();
  const projects = useOrbitData<ProjectD[]>('project');

  useEffect(() => {
    if (team) setIsAdmin(userIsOrgAdmin(team));
    else setIsAdmin(userIsAdmin);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [team, userIsAdmin]);

  useEffect(() => {
    if (!isAdmin) {
      setProjectRec(findRecord(memory, 'project', proj ?? project) as ProjectD);
    }
  }, [memory, proj, project, isAdmin, projects]);

  useEffect(() => {
    const editgroup = related(projectRec, 'editsheetgroup');
    const edituser = related(projectRec, 'editsheetuser');

    const editSheetBase =
      isAdmin ||
      (Boolean(editgroup) &&
        myGroups.findIndex((g) => g.id === editgroup) > -1) ||
      (Boolean(edituser) && edituser === user);

    // Offline sheet edits are saved locally and synced later (TT-7904).
    setCanEditSheet(editSheetBase ?? false);

    const publishgroup = related(projectRec, 'publishgroup');
    const publishuser = related(projectRec, 'publishuser');

    setCanPublish(
      (isAdmin ||
        (Boolean(publishgroup) &&
          myGroups.findIndex((g) => g.id === publishgroup) > -1) ||
        (Boolean(publishuser) && publishuser === user)) ??
        false
    );
  }, [projectRec, myGroups, isAdmin, user]);

  return { canEditSheet, canPublish };
};
