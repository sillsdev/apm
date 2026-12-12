import { memberRoleToSave } from './memberRoleToSave';

describe('memberRoleToSave', () => {
  it('saves a role an admin changed for a member', () => {
    expect(
      memberRoleToSave({
        canEditRole: true,
        currentRoleId: 'member',
        selectedRoleId: 'admin',
      })
    ).toBe('admin');
  });

  it('saves the chosen role for a membership that has none yet', () => {
    expect(
      memberRoleToSave({
        canEditRole: true,
        currentRoleId: undefined,
        selectedRoleId: 'admin',
      })
    ).toBe('admin');
  });

  it('saves nothing when the role is unchanged', () => {
    expect(
      memberRoleToSave({
        canEditRole: true,
        currentRoleId: 'admin',
        selectedRoleId: 'admin',
      })
    ).toBeUndefined();
  });

  // TT-6225: saving your own profile (e.g. a language change) must not
  // overwrite your team role with the dialog's empty role.
  it('saves nothing when no role was selected', () => {
    expect(
      memberRoleToSave({
        canEditRole: true,
        currentRoleId: 'admin',
        selectedRoleId: '',
      })
    ).toBeUndefined();
  });

  it('saves nothing when the role is not editable', () => {
    expect(
      memberRoleToSave({
        canEditRole: false,
        currentRoleId: 'admin',
        selectedRoleId: 'member',
      })
    ).toBeUndefined();
  });
});
