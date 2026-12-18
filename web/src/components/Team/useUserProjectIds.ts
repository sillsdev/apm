import { useMemo } from 'react';
import { GroupMembership, ProjectD } from '../../model';
import { useOrbitData } from '../../hoc/useOrbitData';
import { useGlobal } from '../../context/useGlobal';
import { related } from '../../crud/related';

/** Projects whose group the signed-in user is in. Scopes web Upload Pending so
 * another user's recordings on a shared device (Orbit keeps them) are never
 * shown or sent with this token. Same filter as TeamContext `userProjects`. */
export function useUserProjectIds(): ReadonlySet<string> {
  const [user] = useGlobal('user');
  const projects = useOrbitData<ProjectD[]>('project');
  const groupMemberships = useOrbitData<GroupMembership[]>('groupmembership');
  return useMemo(() => {
    if (!user) return new Set<string>();
    const groupIds = new Set(
      groupMemberships
        .filter((gm) => related(gm, 'user') === user)
        .map((gm) => related(gm, 'group'))
    );
    return new Set(
      projects.filter((p) => groupIds.has(related(p, 'group'))).map((p) => p.id)
    );
  }, [user, projects, groupMemberships]);
}
