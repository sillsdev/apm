export interface CanEditMemberRoleArgs {
  userIsAdmin: boolean;
  /** The member being edited; empty for your own profile, "Add…" when adding. */
  editId: string | undefined;
  email: string;
}

/** The one rule for showing the team-role selector and saving its value. */
export const canEditMemberRole = ({
  userIsAdmin,
  editId,
  email,
}: CanEditMemberRoleArgs): boolean =>
  userIsAdmin && Boolean(editId) && !/Add/i.test(editId ?? '') && email !== '';
