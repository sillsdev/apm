import { canEditMemberRole } from './canEditMemberRole';

describe('canEditMemberRole', () => {
  const editing = { userIsAdmin: true, editId: 'u2', email: 'a@b.c' };

  it('lets an admin edit an existing member with an email', () => {
    expect(canEditMemberRole(editing)).toBe(true);
  });

  it('is false for a non-admin', () => {
    expect(canEditMemberRole({ ...editing, userIsAdmin: false })).toBe(false);
  });

  it('is false for your own profile (no member being edited)', () => {
    expect(canEditMemberRole({ ...editing, editId: undefined })).toBe(false);
    expect(canEditMemberRole({ ...editing, editId: '' })).toBe(false);
  });

  // Add mode saves through handleAdd, which never writes the role.
  it('is false while adding a member', () => {
    expect(canEditMemberRole({ ...editing, editId: 'Add' })).toBe(false);
  });

  it('is false until the member has an email', () => {
    expect(canEditMemberRole({ ...editing, email: '' })).toBe(false);
  });
});
