import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MemorySource from '@orbit/memory';
import { RecordKeyMap } from '@orbit/records';
import { schema } from '../../schema';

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

jest.mock('../../../api-variable', () => ({
  ...jest.requireActual('../../../api-variable'),
  isElectron: true,
}));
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
// Stable reference: HeadStatus has an effect that depends on this array.
const mockOfflineProjects = [{ attributes: { offlineAvailable: true } }];
jest.mock('../../hoc/useOrbitData', () => ({
  useOrbitData: () => mockOfflineProjects,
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
import { UnsavedContext } from '../../context/UnsavedContext';

const renderStatus = () =>
  render(
    <HeadStatus handleMenu={mockHandleMenu} onUpdateTipOpen={jest.fn()} />
  );

/** Renders as when a take is being recorded on the Record step. */
const renderStatusWhileRecording = () => {
  const state = { leaveBlocked: true };
  return render(
    <UnsavedContext.Provider
      value={{ state: state as never, setState: jest.fn() }}
    >
      <HeadStatus handleMenu={mockHandleMenu} onUpdateTipOpen={jest.fn()} />
    </UnsavedContext.Provider>
  );
};

const LAST_SYNC = '2026-12-01T10:00:00.000Z';
const AFTER_SYNC = '2026-12-02T10:00:00.000Z';

const memoryWith = async (passageUpdated: string) => {
  const memory = new MemorySource({ schema, keyMap: new RecordKeyMap() });
  await memory.update((t) => [
    t.addRecord({
      type: 'offlineproject',
      id: 'op1',
      attributes: { snapshotDate: LAST_SYNC, offlineAvailable: true },
    }),
    t.addRecord({
      type: 'passage',
      id: 'pa1',
      attributes: { dateUpdated: passageUpdated },
    }),
  ]);
  return memory;
};

describe('HeadStatus Go Online', () => {
  beforeEach(async () => {
    mockHandleMenu.mockClear();
    localStorage.setItem('user-id', 'u1');
    Object.assign(mockGlobals, {
      connected: true,
      offline: true,
      offlineOnly: false,
      plan: '',
      project: '',
      memory: await memoryWith(AFTER_SYNC),
    });
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('goes online without a warning when nothing was edited offline', async () => {
    mockGlobals.memory = await memoryWith(LAST_SYNC);
    renderStatus();
    await userEvent.click(screen.getByRole('button', { name: 'Go Online' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mockHandleMenu).toHaveBeenCalledWith('Logout', null);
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

  // TT-7972: switching mid-take would log out with the take unsaved.
  it.each([
    ['Go Online', true],
    ['Go Offline', false],
  ])('disables %s while a take is recording', (name, offline) => {
    mockGlobals.offline = offline;
    renderStatusWhileRecording();
    expect(screen.getByRole('button', { name })).toBeDisabled();
  });

  it('disables reconnecting while a take is recording', () => {
    mockGlobals.connected = false;
    renderStatusWhileRecording();
    expect(screen.getByTestId('CloudOffIcon').closest('button')).toBeDisabled();
  });
});
