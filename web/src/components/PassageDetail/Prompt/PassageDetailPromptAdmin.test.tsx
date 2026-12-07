import { render, waitFor } from '@testing-library/react';
import PassageDetailPromptAdmin from './PassageDetailPromptAdmin';

/**
 * Leaving the prompt step with an unsaved take and choosing not to save
 * clears the tool. That must discard only the unsaved take: the prompt
 * already saved for the section stays.
 */

const mockDeleteSectionResource = jest.fn().mockResolvedValue(undefined);
const mockClearCompleted = jest.fn();
const savedPrompt = { id: 'sr1', type: 'sectionresource' };

jest.mock('../../../context/usePassageDetailContext', () => () => ({
  rowData: [],
  section: { id: 's1', type: 'section' },
  currentstep: 'step1',
  forceRefresh: jest.fn(),
  setRecording: jest.fn(),
  setPromptDockedRecordButton: jest.fn(),
  passage: { id: 'p1', type: 'passage' },
  sharedResource: undefined,
}));
jest.mock('./usePromptSectionResource', () => ({
  usePromptSectionResource: () => ({
    promptMediaId: 'm1',
    sectionResource: savedPrompt,
    hasPrompt: true,
  }),
}));
jest.mock('../../../crud', () => ({
  ArtifactTypeSlug: { Resource: 'resource' },
  MediaSt: { FETCHED: 'fetched' },
  remoteIdGuid: jest.fn(),
  useArtifactType: () => ({ getTypeId: () => 'art1' }),
  useOrganizedBy: () => ({ getOrganizedBy: () => 'Story' }),
  useSecResCreate: () => ({ AddSectionResource: jest.fn() }),
  useSecResDelete: () => mockDeleteSectionResource,
}));
jest.mock('../../../context/UnsavedContext', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  return {
    UnsavedContext: ReactActual.createContext({
      state: {
        startSave: jest.fn(),
        toolChanged: jest.fn(),
        toolsChanged: {},
        clearRequested: (id: string) => id === 'PromptTool',
        clearCompleted: (id: string) => mockClearCompleted(id),
      },
    }),
  };
});
jest.mock('../../../context/useGlobal', () => ({
  useGlobal: (key: string) => [key === 'memory' ? {} : false, jest.fn()],
}));
jest.mock('react-redux', () => ({
  shallowEqual: jest.fn(),
  useSelector: () => ({
    adminInstructions: '',
    NoSaveWoMedia: '',
  }),
}));
jest.mock('../../../selector', () => ({
  promptSelector: jest.fn(),
  sharedSelector: jest.fn(),
}));
jest.mock('../../../utils/useStepPermission', () => ({
  useStepPermissions: () => ({
    canDoSectionStep: () => true,
    canAlwaysDoStep: () => true,
  }),
}));
jest.mock('../../../crud/isLinkedNote', () => ({ isLinkedNote: () => false }));
jest.mock('../../../utils', () => ({ useMobile: () => ({ isMobile: false }) }));
jest.mock('../../MediaRecord', () => ({
  __esModule: true,
  default: () => null,
}));

describe('PassageDetailPromptAdmin', () => {
  it('keeps the saved prompt when an unsaved take is discarded', async () => {
    render(<PassageDetailPromptAdmin />);

    await waitFor(() =>
      expect(mockClearCompleted).toHaveBeenCalledWith('PromptTool')
    );
    expect(mockDeleteSectionResource).not.toHaveBeenCalled();
  });
});
