export interface MemberRoleToSaveArgs {
  /** From canEditMemberRole: only then is the selected role the user's choice. */
  canEditRole: boolean;
  currentRoleId: string | undefined;
  selectedRoleId: string;
}

/** The role to write to the membership on save, or undefined for none. */
export const memberRoleToSave = ({
  canEditRole,
  currentRoleId,
  selectedRoleId,
}: MemberRoleToSaveArgs): string | undefined =>
  canEditRole && selectedRoleId && selectedRoleId !== currentRoleId
    ? selectedRoleId
    : undefined;
