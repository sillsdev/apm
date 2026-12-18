import { fireEvent, render, screen } from '@testing-library/react';
import { PublishDestinationEnum as D } from '../crud/usePublishDestination';

const mockStrings = {
  yes: 'Yes',
  no: 'No',
  areYouSure: 'Are you sure?',
  publish: 'Publish',
  cancel: 'Cancel',
  passages: 'Passages',
  beta: 'Beta {0}',
  public: 'Public {0}',
  none: 'Not published',
  Internalization: 'Internalization',
  publishing: 'Publishing',
};

interface ISetup {
  hasBible: boolean;
  needsBible: boolean;
  setupTeam?: { id: string };
}
let mockSetup: ISetup;

jest.mock('react-redux', () => ({
  useSelector: () => mockStrings,
  shallowEqual: jest.fn(),
}));
jest.mock('../selector', () => ({
  alertSelector: jest.fn(),
  cardsSelector: jest.fn(),
  mediaTabSelector: jest.fn(),
  passageTypeSelector: jest.fn(),
  planSheetSelector: jest.fn(),
  publishLevelSelector: jest.fn(),
  publishToSelector: jest.fn(),
  sharedSelector: jest.fn(),
}));
jest.mock('../crud', () => ({
  ...jest.requireActual('../crud/usePublishDestination'),
  ...jest.requireActual('../crud/usePublishLevel'),
  useOrganizedBy: () => ({ getOrganizedBy: () => 'Section' }),
}));
jest.mock('./useBibleSetup', () => ({
  useBibleSetup: () => mockSetup,
  useBibleRequiredText: () => 'A Bible is required',
}));
jest.mock('./Team/BibleSetupDialog', () => {
  const MockBibleSetupDialog = ({ onClose }: { onClose: () => void }) => (
    <button onClick={onClose}>close setup</button>
  );
  MockBibleSetupDialog.displayName = 'MockBibleSetupDialog';
  return { __esModule: true, default: MockBibleSetupDialog };
});
jest.mock('../control/ShowLink', () => ({
  __esModule: true,
  default: () => null,
}));

import ConfirmPublishDialog from './ConfirmPublishDialog';

const renderDialog = (
  props: Partial<{
    current: D[];
    sharedProject: boolean;
    hasPublishing: boolean;
  }> = {}
) =>
  render(
    <ConfirmPublishDialog
      context="media"
      current={props.current ?? []}
      sharedProject={props.sharedProject ?? true}
      hasPublishing={props.hasPublishing ?? true}
      noResponse={jest.fn()}
      yesResponse={jest.fn().mockResolvedValue(undefined)}
    />
  );

const checkbox = (name: string) =>
  screen.getByRole('checkbox', { name }) as HTMLInputElement;
const yes = () => screen.getByRole('button', { name: 'Yes' });

describe('ConfirmPublishDialog without a Bible (TT-7924)', () => {
  beforeEach(() => {
    mockSetup = { hasBible: false, needsBible: true };
  });

  it('does not tick Akuo or obthelps.org by default', () => {
    renderDialog();
    expect(checkbox('Akuo').checked).toBe(false);
    expect(checkbox('obthelps.org').checked).toBe(false);
    expect(checkbox('Internalization').checked).toBe(true);
    expect(yes()).toBeEnabled();
  });

  it('ticks Akuo and obthelps.org by default when the team has a Bible', () => {
    mockSetup = { hasBible: true, needsBible: false };
    renderDialog();
    expect(checkbox('Akuo').checked).toBe(true);
    expect(checkbox('obthelps.org').checked).toBe(true);
    expect(yes()).toBeEnabled();
  });

  it('keeps Yes disabled while obthelps.org is still chosen', () => {
    renderDialog({ current: [D.OBTHelps] });
    expect(checkbox('obthelps.org')).toBeEnabled();
    fireEvent.click(checkbox('Aquifer'));
    expect(yes()).toBeDisabled();
    fireEvent.click(checkbox('obthelps.org'));
    expect(yes()).toBeEnabled();
  });

  it('lets the user untick Akuo but not tick it again', () => {
    renderDialog({ current: [D.AkuoPublic] });
    fireEvent.click(checkbox('Aquifer'));
    expect(yes()).toBeDisabled();
    expect(checkbox('Akuo')).toBeEnabled();
    fireEvent.click(checkbox('Akuo'));
    expect(checkbox('Akuo').checked).toBe(false);
    expect(checkbox('Akuo')).toBeDisabled();
    expect(yes()).toBeEnabled();
  });

  it('shows Cancel, not No, after a change', () => {
    renderDialog();
    fireEvent.click(checkbox('Aquifer'));
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'No' })).toBeNull();
  });

  it('opens Bible setup for publishing rows and offers it again after closing', () => {
    mockSetup = { ...mockSetup, setupTeam: { id: 'team-1' } };
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'close setup' }));
    expect(screen.queryByRole('button', { name: 'close setup' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Publishing' }));
    expect(
      screen.getByRole('button', { name: 'close setup' })
    ).toBeInTheDocument();
  });

  it('offers Bible setup without opening it when there are no publishing rows', () => {
    mockSetup = { ...mockSetup, setupTeam: { id: 'team-1' } };
    renderDialog({ hasPublishing: false, sharedProject: false });
    expect(screen.queryByRole('button', { name: 'close setup' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Publishing' })
    ).toBeInTheDocument();
  });

  it('enables the Akuo levels once the Bible is saved', () => {
    const { rerender } = renderDialog({ sharedProject: false });
    expect(screen.getByRole('radio', { name: 'Beta Akuo' })).toBeDisabled();
    mockSetup = { hasBible: true, needsBible: false };
    rerender(
      <ConfirmPublishDialog
        context="media"
        current={[]}
        sharedProject={false}
        hasPublishing={true}
        noResponse={jest.fn()}
        yesResponse={jest.fn().mockResolvedValue(undefined)}
      />
    );
    expect(screen.getByRole('radio', { name: 'Beta Akuo' })).toBeEnabled();
  });
});
