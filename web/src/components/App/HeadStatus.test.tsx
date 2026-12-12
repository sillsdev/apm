import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mockStrings = {
  goOnline: 'Go Online',
  goOffline: 'Go Offline',
  goOnlineReplaces: 'Web changes will be replaced.',
  cancel: 'Cancel',
  mustBeOnline: 'Must be online',
  updateAvailable: '',
};
const mockGlobals: Record<string, unknown> = {};
const mockHandleMenu = jest.fn();

jest.mock('../../../api-variable', () => ({ isElectron: true }));
jest.mock('../../context/useGlobal', () => ({
  useGlobal: (key: string) => [mockGlobals[key], jest.fn()],
  useGetGlobal: () => (key: string) => mockGlobals[key],
}));
jest.mock('react-redux', () => ({
  useSelector: (sel: (s: unknown) => unknown) =>
    sel({ orbit: { status: undefined }, strings: { lang: 'en' } }),
  shallowEqual: jest.fn(),
}));
jest.mock('../../selector', () => ({
  mainSelector: () => mockStrings,
  sharedSelector: () => mockStrings,
  alertSelector: () => mockStrings,
}));
jest.mock('../../utils/useCheckOnline', () => ({
  useCheckOnline: () => (cb: (online: boolean) => void) => cb(true),
}));
jest.mock('../../hoc/SnackBar', () => ({
  useSnackBar: () => ({ showMessage: jest.fn() }),
}));
jest.mock('../../hoc/useOrbitData', () => ({
  useOrbitData: () => [{ attributes: { offlineAvailable: true } }],
}));
jest.mock('../../crud/usePlan', () => ({
  usePlan: () => ({ getPlan: () => undefined }),
}));
jest.mock('../../crud/useOfflnProjRead', () => ({
  useOfflnProjRead: () => jest.fn(),
}));
jest.mock('../../crud/useVProjectRead', () => ({
  useVProjectRead: () => jest.fn(),
}));
jest.mock('../../crud/useLoadProjectData', () => ({
  useLoadProjectData: () => jest.fn(),
}));
jest.mock('../../crud/useOfflineAvailToggle', () => ({
  useOfflineAvailToggle: () => jest.fn(),
}));
jest.mock('../../utils/logErrorService', () => ({
  __esModule: true,
  default: jest.fn(),
  Severity: { error: 'error' },
}));
jest.mock('./useUpdateCheck', () => ({
  appVersion: '1.0.0',
  openUpdateDownload: jest.fn(),
}));
jest.mock('../../utils/appUpdate', () => ({
  formatReleaseDate: () => '',
  isNewerVersion: () => false,
}));
jest.mock('../../utils/useMobile', () => ({
  useMobile: () => ({ isMobile: false }),
}));
jest.mock('react-router-dom', () => ({
  useLocation: () => ({ pathname: '/plan/p1/0' }),
}));

import { HeadStatus } from './HeadStatus';

const renderStatus = () =>
  render(
    <HeadStatus handleMenu={mockHandleMenu} onUpdateTipOpen={jest.fn()} />
  );

describe('HeadStatus Go Online', () => {
  beforeEach(() => {
    mockHandleMenu.mockClear();
    localStorage.setItem('user-id', 'u1');
    Object.assign(mockGlobals, {
      connected: true,
      offline: true,
      offlineOnly: false,
      plan: '',
      project: '',
    });
  });

  // TT-7693: going online replaces web edits made while offline.
  it('warns that web changes will be replaced before going online', async () => {
    renderStatus();
    await userEvent.click(screen.getByRole('button', { name: 'Go Online' }));

    expect(screen.getByRole('dialog')).toHaveTextContent(
      'Web changes will be replaced.'
    );
    expect(mockHandleMenu).not.toHaveBeenCalled();
  });

  it('goes online once the warning is accepted', async () => {
    renderStatus();
    await userEvent.click(screen.getByRole('button', { name: 'Go Online' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Go Online',
      })
    );

    expect(mockHandleMenu).toHaveBeenCalledWith('Logout', null);
  });

  it('stays offline when the warning is cancelled', async () => {
    renderStatus();
    await userEvent.click(screen.getByRole('button', { name: 'Go Online' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(mockHandleMenu).not.toHaveBeenCalled();
  });

  it('goes offline without the warning', async () => {
    mockGlobals.offline = false;
    renderStatus();
    await userEvent.click(screen.getByRole('button', { name: 'Go Offline' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mockHandleMenu).toHaveBeenCalledWith('Logout', 'cloud');
  });
});
