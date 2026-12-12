export interface MemberRoleToSaveArgs {
  /** An admin editing another member; only then is the role selectable. */
  isEditingMember: boolean;
  currentRoleId: string | undefined;
  selectedRoleId: string;
}

/** The role to write to the membership on save, or undefined for none. */
export const memberRoleToSave = ({
  isEditingMember,
  currentRoleId,
  selectedRoleId,
}: MemberRoleToSaveArgs): string | undefined =>
  isEditingMember && selectedRoleId && selectedRoleId !== currentRoleId
    ? selectedRoleId
    : undefined;
