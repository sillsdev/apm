/**
 * TT-7974: what the user enters in the resource fields (Title, Category, the
 * "Available for" radio) survives switching Upload ↔ Record.
 *
 * Renders the real step, its toggle, the record panel and ResourceData; only
 * the recorder, the file picker and their app-wide dependencies are mocked.
 * Like the wizard, the host seeds ResourceData with an empty title and no
 * category, so a remount of the fields would show up as lost input.
 */
import { useRef, useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { UploadType } from '../../UploadType';
import {
  ResourceUploadContext,
  type IResourceUploadContext,
} from './ResourceUploadContext';
import { ResourceTypeEnum } from './ResourceTypeEnum';

jest.mock('react-redux', () => ({
  shallowEqual: jest.fn(),
  useSelector: () => ({
    // toggle
    uploadTab: 'Upload',
    recordResource: 'Record',
    // footer
    upload: 'Upload file',
    next: 'Next',
    // ResourceData
    title: 'Title',
    tip1a: 'Available for',
    currentResource: 'Current {0}',
    uploadProject: 'Multiple {0}',
    passageResource: 'Passage',
  }),
}));
jest.mock('../../../selector', () => ({
  mediaUploadSelector: jest.fn(),
  resourceSelector: jest.fn(),
  passageDetailArtifactsSelector: jest.fn(),
}));
jest.mock('../../../crud', () => ({
  useMediaUpload: () => jest.fn(),
  ArtifactCategoryType: { Resource: 'resource' },
  SCRIPTURE_CATEGORY_SLUG: 'scripture',
  useOrganizedBy: () => ({ getOrganizedBy: () => 'Section' }),
}));
jest.mock('../../../context/usePassageDetailContext', () => ({
  __esModule: true,
  default: () => ({ section: undefined, passage: undefined }),
}));
jest.mock('../../../context/UnsavedContext', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return {
    UnsavedContext: createContext({ state: { startSave: jest.fn() } }),
  };
});
jest.mock('../../../control', () => ({
  Button: ({
    id,
    onClick,
    disabled,
    children,
  }: {
    id?: string;
    onClick?: () => void;
    disabled?: boolean;
    children?: React.ReactNode;
  }) => (
    <button type="button" id={id} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
}));
jest.mock('../../MediaRecord', () => ({
  __esModule: true,
  default: () => <div data-testid="recorder" />,
}));
jest.mock('../../MediaUploadContent', () => ({
  __esModule: true,
  default: () => <div data-testid="file-picker" />,
}));
jest.mock('../../SpeakerName', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../../Busy', () => ({ __esModule: true, default: () => null }));
jest.mock('../../../control/LinkEdit', () => ({ LinkEdit: () => null }));
jest.mock('../../../control/MarkDownEdit', () => ({
  MarkDownEdit: () => null,
}));
jest.mock('../../../control/MarkDownView', () => ({
  MarkDownView: () => null,
}));
// A picker that keeps its own selection and seeds it from initCategory only at
// mount, as the real one does: a remount would drop the user's choice.
jest.mock('../../Sheet/SelectArtifactCategory', () => {
  const { useState: useStateActual } =
    jest.requireActual<typeof import('react')>('react');
  const Picker = ({
    initCategory,
    onCategoryChange,
  }: {
    initCategory?: string;
    onCategoryChange: (id: string) => void;
  }) => {
    const [value, setValue] = useStateActual(initCategory ?? '');
    return (
      <select
        aria-label="Category"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          onCategoryChange(e.target.value);
        }}
      >
        <option value="" />
        <option value="cat-1">Category 1</option>
      </select>
    );
  };
  return { __esModule: true, default: Picker };
});

import ResourceUploadStep from './ResourceUploadStep';
import ResourceData from './ResourceData';

function Host() {
  const [resourceKind, setResourceKind] = useState(
    ResourceTypeEnum.sectionResource
  );
  const cancelled = useRef(false);
  const controlsRef = useRef({ handleAddOrSave: null, handleCancel: null });
  const value: IResourceUploadContext = {
    active: true,
    isAddingAudioResource: true,
    uploadType: UploadType.Resource,
    artifactId: 'art-1',
    defaultFilename: 'resource',
    cancelled,
    controlsRef,
    metaData: (
      <ResourceData
        uploadType={UploadType.Resource}
        initDescription=""
        onDescriptionChange={jest.fn()}
        onCategoryChange={jest.fn()}
        resourceKind={resourceKind}
        onResourceKindChange={setResourceKind}
        allowGeneralResourceOption
      />
    ),
  };
  return (
    <ResourceUploadContext.Provider value={value}>
      <ResourceUploadStep />
    </ResourceUploadContext.Provider>
  );
}

const toggleTo = (name: 'Upload' | 'Record') =>
  fireEvent.click(screen.getByRole('button', { name }));

describe('ResourceUploadStep: resource fields across Upload ↔ Record (TT-7974)', () => {
  it('keeps the title, category and scope when toggling', () => {
    render(<Host />);
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'My title' },
    });
    fireEvent.change(screen.getByLabelText('Category'), {
      target: { value: 'cat-1' },
    });
    fireEvent.click(screen.getByLabelText('Current Passage'));

    toggleTo('Record');
    expect(screen.getByTestId('recorder')).toBeInTheDocument();
    toggleTo('Upload');
    expect(screen.getByTestId('file-picker')).toBeInTheDocument();
    toggleTo('Record');

    expect(screen.getByLabelText('Title')).toHaveValue('My title');
    expect(screen.getByLabelText('Category')).toHaveValue('cat-1');
    expect(screen.getByLabelText('Current Passage')).toBeChecked();
  });
});
