import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { OrganizationD } from '../../model';

const mockSaveBible = jest.fn();
const mockWaitForToolSaves = jest.fn();
const mockLogError = jest.fn();
const mockShowMessage = jest.fn();
let mockWaitToolIds: string[] | undefined;
const mockBible = { type: 'bible', attributes: { bibleId: 'ENGNEW' } };
let mockIsComplete = true;
let expansionProps: {
  defaultExpanded?: boolean;
  disabled?: boolean;
  onRecording: (recording: boolean) => void;
};

jest.mock('react-redux', () => ({
  useSelector: () => ({
    publishing: 'Publishing',
    cancel: 'Cancel',
    save: 'Save',
  }),
  shallowEqual: jest.fn(),
}));
jest.mock('../../selector', () => ({ cardsSelector: jest.fn() }));
jest.mock('../../crud/useBible', () => ({
  useBible: () => ({ saveBible: mockSaveBible }),
}));
jest.mock('../../hoc/SnackBar', () => ({
  useSnackBar: () => ({ showMessage: mockShowMessage }),
}));
jest.mock('../../context/useGlobal', () => ({
  useGlobal: () => ['reporter', jest.fn()],
}));
jest.mock('../../context/useWaitForToolSaves', () => ({
  useWaitForToolSaves: (toolIds?: string[]) => {
    mockWaitToolIds = toolIds;
    return mockWaitForToolSaves;
  },
}));
jest.mock('../../utils/logErrorService', () => ({
  Severity: { error: 'error' },
  logError: (...args: unknown[]) => mockLogError(...args),
}));
jest.mock('../useBibleSetup', () => ({
  useBibleRequiredText: () => 'A Bible is required',
}));
jest.mock('./useBibleSettings', () => ({
  useBibleSettings: () => ({
    setValue: jest.fn(),
    getSaveValues: () => ({
      bible: mockBible,
      bibleMediafile: 'm1',
      isoMediafile: 'm2',
    }),
    isComplete: mockIsComplete,
    hasInvalidId: false,
    expansionProps: {},
  }),
}));
jest.mock('../PublishExpansion', () => {
  const MockPublishExpansion = (props: typeof expansionProps) => {
    expansionProps = props;
    return null;
  };
  MockPublishExpansion.displayName = 'MockPublishExpansion';
  return {
    __esModule: true,
    default: MockPublishExpansion,
    publishToolIds: ['iso-tool', 'name-tool'],
  };
});

import BibleSetupDialog from './BibleSetupDialog';

const team = { id: 'team-1' } as OrganizationD;

describe('BibleSetupDialog (TT-7924)', () => {
  beforeEach(() => {
    mockSaveBible.mockReset().mockResolvedValue(undefined);
    mockWaitForToolSaves.mockReset().mockResolvedValue(undefined);
    mockLogError.mockReset();
    mockShowMessage.mockReset();
    mockIsComplete = true;
  });

  const save = () => screen.getByRole('button', { name: 'Save' });

  it('shows the warning with the Bible settings open', () => {
    render(<BibleSetupDialog team={team} onClose={jest.fn()} />);
    expect(screen.getByText('A Bible is required')).toBeInTheDocument();
    expect(expansionProps.defaultExpanded).toBe(true);
  });

  it('waits only for its own recordings, not the page behind it', () => {
    render(<BibleSetupDialog team={team} onClose={jest.fn()} />);
    expect(mockWaitToolIds).toEqual(['iso-tool', 'name-tool']);
  });

  it('cannot save until the Bible id and name are set', () => {
    mockIsComplete = false;
    render(<BibleSetupDialog team={team} onClose={jest.fn()} />);
    expect(save()).toBeDisabled();
  });

  it('cannot save while recording', () => {
    render(<BibleSetupDialog team={team} onClose={jest.fn()} />);
    act(() => expansionProps.onRecording(true));
    expect(save()).toBeDisabled();
  });

  it('saves the Bible for the team after recordings save, then closes', async () => {
    const onClose = jest.fn();
    render(<BibleSetupDialog team={team} onClose={onClose} />);
    fireEvent.click(save());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockWaitForToolSaves).toHaveBeenCalled();
    expect(mockSaveBible).toHaveBeenCalledWith(
      { bible: mockBible, bibleMediafile: 'm1', isoMediafile: 'm2' },
      'team-1'
    );
  });

  it('reports a failed save and stays open', async () => {
    mockSaveBible.mockRejectedValue(new Error('offline'));
    const onClose = jest.fn();
    render(<BibleSetupDialog team={team} onClose={onClose} />);
    fireEvent.click(save());
    await waitFor(() => expect(mockLogError).toHaveBeenCalled());
    expect(mockShowMessage).toHaveBeenCalledWith('offline');
    expect(onClose).not.toHaveBeenCalled();
    expect(save()).toBeEnabled();
  });

  it('reports a recording that does not finish saving, without saving the Bible', async () => {
    mockWaitForToolSaves.mockRejectedValue(new Error('Save timed out'));
    const onClose = jest.fn();
    render(<BibleSetupDialog team={team} onClose={onClose} />);
    fireEvent.click(save());
    await waitFor(() => expect(mockLogError).toHaveBeenCalled());
    expect(mockShowMessage).toHaveBeenCalledWith('Save timed out');
    expect(mockSaveBible).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(save()).toBeEnabled();
  });

  it('locks the publishing fields while saving', async () => {
    mockWaitForToolSaves.mockReturnValue(new Promise(() => {}));
    render(<BibleSetupDialog team={team} onClose={jest.fn()} />);
    expect(expansionProps.disabled).toBe(false);
    fireEvent.click(save());
    await waitFor(() => expect(expansionProps.disabled).toBe(true));
  });

  it('cannot be closed with Escape while saving', async () => {
    mockWaitForToolSaves.mockReturnValue(new Promise(() => {}));
    const onClose = jest.fn();
    render(<BibleSetupDialog team={team} onClose={onClose} />);
    fireEvent.click(save());
    await waitFor(() => expect(save()).toBeDisabled());
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes without saving on Cancel', () => {
    const onClose = jest.fn();
    render(<BibleSetupDialog team={team} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
    expect(mockSaveBible).not.toHaveBeenCalled();
  });
});
