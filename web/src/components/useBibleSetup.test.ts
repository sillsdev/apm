import { renderHook } from '@testing-library/react';

let mockOrgBible:
  { attributes: { bibleId?: string; bibleName?: string } } | undefined;
let mockCanUserPublish: boolean | undefined;
const mockTeams = [{ id: 'team-1' }];

jest.mock('react-redux', () => ({
  useSelector: () => ({
    bibleRequired: 'Needed for {0} or {1}.',
  }),
  shallowEqual: jest.fn(),
}));
jest.mock('../selector', () => ({ publishLevelSelector: jest.fn() }));
jest.mock('../context/useGlobal', () => ({
  useGlobal: () => ['team-1', jest.fn()],
}));
jest.mock('../crud/useBible', () => ({
  useBible: () => ({ getOrgBible: () => mockOrgBible }),
}));
jest.mock('../hoc/useOrbitData', () => ({
  useOrbitData: (model: string) => (model === 'organization' ? mockTeams : []),
}));
jest.mock('../utils/useCanPublish', () => ({
  useUserCanPublish: () => ({ canUserPublish: mockCanUserPublish }),
}));

import { useBibleRequiredText, useBibleSetup } from './useBibleSetup';

describe('useBibleSetup', () => {
  beforeEach(() => {
    mockOrgBible = undefined;
    mockCanUserPublish = true;
  });

  const setup = (hasPublishing: boolean, sharedProject: boolean) =>
    renderHook(() => useBibleSetup(hasPublishing, sharedProject)).result
      .current;

  it('has no Bible when the team Bible has no name', () => {
    mockOrgBible = { attributes: {} };
    expect(setup(true, true).hasBible).toBe(false);
  });

  it('has no Bible without a Bible Id', () => {
    mockOrgBible = { attributes: { bibleName: 'Bible' } };
    expect(setup(true, true).hasBible).toBe(false);
  });

  it('has a Bible once the team Bible has an id and a name', () => {
    mockOrgBible = { attributes: { bibleId: 'ENGESV', bibleName: 'Bible' } };
    expect(setup(true, true)).toEqual({
      hasBible: true,
      needsBible: false,
      setupTeam: undefined,
    });
  });

  it('needs a Bible with publishing rows', () => {
    expect(setup(true, true).needsBible).toBe(true);
  });

  it('needs a Bible for the Akuo levels of a project that is not shared', () => {
    expect(setup(false, false).needsBible).toBe(true);
  });

  it('does not need a Bible for a shared project without publishing rows', () => {
    expect(setup(false, true).needsBible).toBe(false);
  });

  it('offers the team for setup only when the user can publish', () => {
    expect(setup(true, true).setupTeam).toBe(mockTeams[0]);
    mockCanUserPublish = false;
    expect(setup(true, true).setupTeam).toBeUndefined();
  });
});

describe('useBibleRequiredText', () => {
  it('names Akuo and OBT Helps', () => {
    expect(renderHook(() => useBibleRequiredText()).result.current).toBe(
      'Needed for Akuo or OBT Helps.'
    );
  });
});
