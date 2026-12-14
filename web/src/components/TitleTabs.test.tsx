jest.mock('react-redux', () => ({
  useSelector: jest.fn(),
  shallowEqual: jest.fn(),
}));

jest.mock('../selector', () => ({
  sharedSelector: () => undefined,
  mediaTitleSelector: () => undefined,
}));

jest.mock('../crud', () => ({
  VernacularTag: null,
  ArtifactTypeSlug: { Title: 'title' },
  useArtifactType: () => ({ getTypeId: () => 'title-type' }),
  useMediaUpload: () => jest.fn(),
}));

jest.mock('../context/useGlobal', () => ({
  useGlobal: () => [false, jest.fn()],
}));

jest.mock('../hoc/SnackBar', () => ({
  useSnackBar: () => ({ showMessage: jest.fn() }),
}));

let mockFinishTitleSave: (success: boolean) => void = () => undefined;
jest.mock('./useTitleSave', () => ({
  useTitleSave: ({ afterSave }: { afterSave: (success: boolean) => void }) => {
    mockFinishTitleSave = afterSave;
    // The title attach waits for the media id to sync, so it is left pending.
    return { afterUploadCb: () => new Promise<void>(() => undefined) };
  },
}));

jest.mock('./TitleUploader', () => ({ TitleUploader: () => null }));

jest.mock('../context/UnsavedContext', () => {
  const R = jest.requireActual<typeof import('react')>('react');
  return {
    UnsavedContext: R.createContext({ state: {}, setState: jest.fn() }),
  };
});

jest.mock('../control', () => {
  const R = jest.requireActual<typeof import('react')>('react');
  const ActionRow = ({ children }: { children: React.ReactNode }) =>
    R.createElement('div', null, children);
  ActionRow.displayName = 'ActionRow';
  const TabBox = ({ children }: { children: React.ReactNode }) =>
    R.createElement('div', null, children);
  TabBox.displayName = 'TabBox';
  const Button = ({
    children,
    onClick,
    disabled,
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    disabled?: boolean;
  }) =>
    R.createElement('button', { type: 'button', onClick, disabled }, children);
  Button.displayName = 'Button';
  return { ActionRow, Button, TabBox, rowSx: {} };
});

jest.mock('./MediaRecord', () => {
  const MockMediaRecord = (props: {
    setCanSave?: (canSave: boolean) => void;
    afterUploadCb?: (mediaId: string | undefined) => Promise<void>;
  }) => (
    <div data-testid="media-record">
      <button type="button" onClick={() => props.setCanSave?.(true)}>
        take
      </button>
      <button type="button" onClick={() => props.afterUploadCb?.('m1')}>
        uploaded
      </button>
    </div>
  );
  MockMediaRecord.displayName = 'MockMediaRecord';
  return { __esModule: true, default: MockMediaRecord };
});

import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useSelector } from 'react-redux';
import { UnsavedContext } from '../context/UnsavedContext';
import TitleTabs from './TitleTabs';
import { useTitleRecorderLock } from './useTitleRecorderLock';

const mockUseSelector = useSelector as unknown as jest.Mock;

let completeSave: (toolId: string) => void = () => undefined;

function FakeUnsaved({ children }: { children: React.ReactNode }) {
  const [requested, setRequested] = useState<string[]>([]);
  completeSave = (toolId) =>
    setRequested((ids) => ids.filter((id) => id !== toolId));
  const state = {
    toolsChanged: requested,
    isChanged: () => false,
    toolChanged: jest.fn(),
    startSave: (toolId: string) => setRequested((ids) => [...ids, toolId]),
    saveRequested: (toolId: string) => requested.includes(toolId),
    saveCompleted: (toolId: string) => completeSave(toolId),
    clearRequested: () => false,
    clearCompleted: jest.fn(),
  };
  return (
    <UnsavedContext.Provider
      value={{ state: state as never, setState: jest.fn() }}
    >
      {children}
    </UnsavedContext.Provider>
  );
}

// Mirrors MediaTitle, which owns the lock and passes it down.
function TitleTabsHost() {
  const { saving, setAttachingTitle } =
    useTitleRecorderLock('MediaTitle-sec1rec');
  return (
    <TitleTabs
      titlekey="sec1"
      defaultFilename="title"
      playing={false}
      onRecording={jest.fn()}
      onMediaIdChange={jest.fn()}
      saving={saving}
      onAttachingTitle={setAttachingTitle}
    />
  );
}

const renderTabs = () =>
  render(
    <FakeUnsaved>
      <TitleTabsHost />
    </FakeUnsaved>
  );

describe('TitleTabs while a recording is saving (TT-5532)', () => {
  beforeEach(() => {
    mockUseSelector.mockReturnValue({
      cancel: 'Cancel',
      save: 'Save',
      record: 'Record',
      upload: 'Upload',
      saving: 'Saving...',
    });
  });

  it('locks Cancel, Save, the tabs and the recorder until the save completes', () => {
    renderTabs();
    fireEvent.click(screen.getByRole('button', { name: 'take' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('tab', { name: 'Record' })).toBeDisabled();
    expect(screen.getByRole('tab', { name: 'Upload' })).toBeDisabled();
    expect(
      screen.getByTestId('media-record').closest('[inert]')
    ).not.toBeNull();
  });

  it('stays locked while the uploaded take is attached to the title', () => {
    renderTabs();
    fireEvent.click(screen.getByRole('button', { name: 'take' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    // MediaRecord marks the tool saved, then hands the media id to the title.
    act(() => completeSave('MediaTitle-sec1rec'));
    fireEvent.click(screen.getByRole('button', { name: 'uploaded' }));

    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByRole('tab', { name: 'Upload' })).toBeDisabled();

    act(() => mockFinishTitleSave(true));

    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
    expect(screen.getByRole('tab', { name: 'Upload' })).toBeEnabled();
  });

  it('unlocks the dialog when the save completes', () => {
    renderTabs();
    fireEvent.click(screen.getByRole('button', { name: 'take' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    // MediaRecord marks the recorder tool saved once the upload finishes.
    act(() => completeSave('MediaTitle-sec1rec'));

    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
    expect(screen.getByRole('tab', { name: 'Upload' })).toBeEnabled();
    expect(screen.getByTestId('media-record').closest('[inert]')).toBeNull();
  });
});
