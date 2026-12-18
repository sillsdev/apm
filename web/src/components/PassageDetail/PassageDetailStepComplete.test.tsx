// eslint-disable-next-line @typescript-eslint/no-unused-vars
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

const mockStepComplete = jest.fn(() => false);
const mockShowMessage = jest.fn();
let mockTool: string;

const stepCompleteCtx = {
  currentstep: 'step-record',
  setCurrentStep: jest.fn(),
  stepComplete: mockStepComplete,
  setStepComplete: jest.fn(),
  setStepCompleteTo: jest.fn(),
  gotoNextStep: jest.fn(),
  psgCompleted: 0,
  section: { id: 's1', type: 'section' },
  passage: { id: 'p1', type: 'passage' },
  sharedResource: undefined as unknown,
  recording: false,
  isBoldWorkflow: true,
  mediafileId: '',
  orgWorkflowSteps: [] as unknown[],
  rowData: [] as unknown[],
};

jest.mock('../../context/usePassageDetailContext', () => () => stepCompleteCtx);

jest.mock('../../crud', () => {
  const { ToolSlug } = jest.requireActual<typeof import('../../crud/toolSlug')>(
    '../../crud/toolSlug'
  );
  return {
    ToolSlug,
    useStepTool: () => ({ tool: mockTool, settings: {} }),
    useArtifactType: () => ({
      slugFromId: (id: string) => id,
    }),
    remoteIdGuid: (_table: string, id: string) => id,
  };
});

jest.mock('../../utils/useStepPermission', () => ({
  useStepPermissions: () => ({
    canDoSectionStep: () => true,
    canAlwaysDoStep: () => true,
  }),
}));

jest.mock('../../utils', () => ({
  useMobile: () => ({ isMobile: false }),
}));

jest.mock('react-router-dom', () => ({
  useLocation: () => ({ pathname: '/detail' }),
}));

jest.mock('../../context/useGlobal', () => ({
  useGlobal: () => [false, jest.fn()],
}));

jest.mock('../../selector', () => ({
  passageDetailStepCompleteSelector: jest.fn(),
  consultantSelector: jest.fn(),
}));

jest.mock('react-redux', () => ({
  useSelector: () => ({
    title: 'Complete',
    setNext: 'Set next',
    priorVersion: 'BT is of version {0}, current is {1}',
  }),
  shallowEqual: jest.fn(),
}));

jest.mock('./usePassageNavigate', () => ({
  usePassageNavigate: () => jest.fn(),
}));

jest.mock('../../context/UnsavedContext', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  return {
    UnsavedContext: ReactActual.createContext({
      state: {
        isChanged: jest.fn(() => false),
        startSave: jest.fn(),
        waitForSave: jest.fn(),
      },
    }),
  };
});

jest.mock('../../hoc/SnackBar', () => ({
  useSnackBar: () => ({ showMessage: mockShowMessage }),
}));

import PassageDetailStepComplete from './PassageDetailStepComplete';
import { ToolSlug } from '../../crud/toolSlug';

describe('PassageDetailStepComplete BOLD Record', () => {
  beforeEach(() => {
    mockTool = ToolSlug.Record;
    stepCompleteCtx.sharedResource = undefined;
    stepCompleteCtx.mediafileId = '';
    stepCompleteCtx.isBoldWorkflow = true;
  });

  it('renders on BOLD desktop Record step', () => {
    render(<PassageDetailStepComplete />);
    expect(
      screen.getByRole('checkbox', { name: 'Complete' })
    ).toBeInTheDocument();
  });

  it('disables complete checkbox when no saved mediafileId', () => {
    render(<PassageDetailStepComplete />);
    expect(screen.getByRole('checkbox', { name: 'Complete' })).toBeDisabled();
  });
});

describe('PassageDetailStepComplete BOLD Careful Speech', () => {
  beforeEach(() => {
    mockTool = ToolSlug.CarefulSpeech;
    stepCompleteCtx.sharedResource = undefined;
    stepCompleteCtx.isBoldWorkflow = true;
  });

  it('renders step complete and bulk-complete controls on BOLD desktop', () => {
    render(<PassageDetailStepComplete />);
    expect(
      screen.getByRole('checkbox', { name: 'Complete' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Set next' })
    ).toBeInTheDocument();
  });

  it('disables Complete on a linked note (TT-5873)', () => {
    stepCompleteCtx.sharedResource = {
      id: 'sr1',
      type: 'sharedresource',
      relationships: {
        passage: { data: { type: 'passage', id: 'source-p' } },
      },
    };
    render(<PassageDetailStepComplete />);
    expect(screen.getByRole('checkbox', { name: 'Complete' })).toBeDisabled();
  });
});

describe('PassageDetailStepComplete Consultant Check', () => {
  const step = (id: string, tool: string, sequencenum: number) => ({
    id,
    attributes: { tool: JSON.stringify({ tool }), sequencenum },
  });
  const vernacular = (id: string, versionNumber: number) => ({
    artifactTypeSlug: 'vernacular',
    isVernacular: true,
    mediafile: { id, attributes: { versionNumber } },
  });
  const wholeBackTranslation = (sourceId: string) => ({
    artifactTypeSlug: 'wholebacktranslation',
    isVernacular: false,
    mediafile: {
      id: `bt-${sourceId}`,
      attributes: { versionNumber: 1 },
      relationships: {
        sourceMedia: { data: { type: 'mediafile', id: sourceId } },
      },
    },
  });
  const priorRows = [
    vernacular('v2', 2),
    vernacular('v1', 1),
    wholeBackTranslation('v1'),
  ];

  beforeEach(() => {
    mockTool = ToolSlug.ConsultantCheck;
    mockStepComplete.mockReturnValue(false);
    stepCompleteCtx.isBoldWorkflow = false;
    stepCompleteCtx.sharedResource = undefined;
    stepCompleteCtx.currentstep = 'check';
    stepCompleteCtx.orgWorkflowSteps = [
      step('wbt', ToolSlug.WholeBackTranslate, 1),
      step('check', ToolSlug.ConsultantCheck, 2),
      step('review', ToolSlug.KeyTerm, 3),
    ];
    stepCompleteCtx.rowData = priorRows;
  });

  it('cannot be completed on a back translation of an earlier version', () => {
    render(<PassageDetailStepComplete />);
    expect(screen.getByRole('checkbox', { name: 'Complete' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Set next' })).toBeDisabled();
  });

  it('can be completed once the current version has a back translation', () => {
    stepCompleteCtx.rowData = [...priorRows, wholeBackTranslation('v2')];
    render(<PassageDetailStepComplete />);
    expect(screen.getByRole('checkbox', { name: 'Complete' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Set next' })).toBeEnabled();
  });

  it('can still be marked incomplete', () => {
    mockStepComplete.mockReturnValue(true);
    render(<PassageDetailStepComplete />);
    expect(screen.getByRole('checkbox', { name: 'Complete' })).toBeEnabled();
  });

  describe('Set complete through a later step', () => {
    beforeEach(() => {
      mockTool = ToolSlug.KeyTerm;
      stepCompleteCtx.currentstep = 'review';
      stepCompleteCtx.setStepCompleteTo = jest.fn(() => Promise.resolve());
      mockShowMessage.mockClear();
    });

    it('completes the other steps and warns that the check stays open', () => {
      render(<PassageDetailStepComplete />);
      fireEvent.click(screen.getByRole('button', { name: 'Set next' }));
      expect(stepCompleteCtx.setStepCompleteTo).toHaveBeenCalledWith('review');
      expect(mockShowMessage).toHaveBeenCalledWith(
        'BT is of version 1, current is 2'
      );
    });

    it('does not warn once the check can be completed', () => {
      stepCompleteCtx.rowData = [...priorRows, wholeBackTranslation('v2')];
      render(<PassageDetailStepComplete />);
      fireEvent.click(screen.getByRole('button', { name: 'Set next' }));
      expect(stepCompleteCtx.setStepCompleteTo).toHaveBeenCalledWith('review');
      expect(mockShowMessage).not.toHaveBeenCalled();
    });
  });
});
