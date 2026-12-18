import { act, renderHook } from '@testing-library/react';
import type { OrganizationMembershipD } from '../model';

const membership = (
  user: string,
  organization: string,
  role: string
): OrganizationMembershipD =>
  ({
    type: 'organizationmembership',
    id: `${user}-${organization}`,
    attributes: {},
    relationships: {
      user: { data: { type: 'user', id: user } },
      organization: { data: { type: 'organization', id: organization } },
      role: { data: { type: 'role', id: role } },
    },
  }) as unknown as OrganizationMembershipD;

// Stable reference, as useOrbitData returns between data changes.
const mockMemberships = [
  membership('u1', 'teamA', 'admin'),
  membership('u1', 'teamB', 'member'),
];
jest.mock('../hoc/useOrbitData', () => ({
  useOrbitData: () => mockMemberships,
}));

import { useMemberRole } from './useMemberRole';

describe('useMemberRole', () => {
  it("starts with the member's role on the team", () => {
    const { result } = renderHook(() => useMemberRole('u1', 'teamA'));
    expect(result.current.role).toBe('admin');
  });

  it('is empty when the member has no membership on the team', () => {
    const { result } = renderHook(() => useMemberRole('u2', 'teamA'));
    expect(result.current.role).toBe('');
  });

  it('returns the chosen role', () => {
    const { result } = renderHook(() => useMemberRole('u1', 'teamA'));
    act(() => result.current.chooseRole('member'));
    expect(result.current.role).toBe('member');
  });

  // TT-6225 review: a role read (or chosen) for one team must not be saved
  // to another team's membership.
  it('re-reads the role when the team changes during an edit', () => {
    const { result, rerender } = renderHook(
      ({ team }) => useMemberRole('u1', team),
      { initialProps: { team: 'teamA' } }
    );
    act(() => result.current.chooseRole('editor'));
    rerender({ team: 'teamB' });
    expect(result.current.role).toBe('member');
  });
});
