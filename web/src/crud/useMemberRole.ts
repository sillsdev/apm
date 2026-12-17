import { useMemo, useState } from 'react';
import { useOrbitData } from '../hoc/useOrbitData';
import type { OrganizationMembershipD } from '../model';
import { related } from './related';

interface RoleChoice {
  memberId: string | undefined;
  team: string;
  roleId: string;
}

/**
 * The member's team role, or the role just chosen for them. A choice applies
 * only to the member and team it was made for, so a team change re-reads it.
 */
export const useMemberRole = (memberId: string | undefined, team: string) => {
  const memberships = useOrbitData<OrganizationMembershipD[]>(
    'organizationmembership'
  );
  const [choice, setChoice] = useState<RoleChoice>();

  const currentRoleId = useMemo(() => {
    const membership = memberships.find(
      (m) =>
        related(m, 'user') === memberId && related(m, 'organization') === team
    );
    return membership ? (related(membership, 'role') as string) : undefined;
  }, [memberships, memberId, team]);

  const isCurrentChoice =
    choice?.memberId === memberId && choice?.team === team;
  const role = (isCurrentChoice ? choice.roleId : currentRoleId) ?? '';
  const chooseRole = (roleId: string) => setChoice({ memberId, team, roleId });

  return { role, currentRoleId, chooseRole };
};
