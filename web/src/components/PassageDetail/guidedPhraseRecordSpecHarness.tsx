/**
 * Shared Jest setup for the PassageDetailGuidedPhraseRecord specs. Import it
 * before the component: its jest.mock calls stub the context, segment hook,
 * Orbit, Redux and player so a spec only sets the state it cares about.
 */
import type { ComponentType, ReactNode } from 'react';
import { render, waitFor } from '@testing-library/react';
import type { IRegion } from '../../crud/useWavesurferRegions';

type RecordingRow = {
  mediafile: { id: string; attributes?: Record<string, unknown> };
};

export const threeRegions: IRegion[] = [
  { start: 0, end: 10, label: '' },
  { start: 10, end: 20, label: '' },
  { start: 20, end: 30, label: '' },
];

/** What the mocks read; reset before each test by resetHarness. */
export const harness = {
  regions: threeRegions,
  completed: new Set<number>(),
  recordingRow: undefined as RecordingRow | undefined,
  /** Props the component last passed to CarefulSpeechControls. */
  controlsProps: undefined as Record<string, unknown> | undefined,
  /** onSegment the component last gave the player. */
  onSegment: undefined as
    ((seg: string, init: boolean) => Promise<void>) | undefined,
};

/** Step settings by step id: two PBT steps, different languages. */
const stepSettings: Record<string, Record<string, unknown>> = {
  'step-sena': { artifactTypeId: 'art1', language: 'Sena|seh' },
  'step-hebrew': { artifactTypeId: 'art1', language: 'Hebrew|he' },
};

export const stubControls = {
  isReady: jest.fn(() => true),
  isPlaying: jest.fn(() => false),
  gotoTime: jest.fn().mockResolvedValue(undefined),
  setPlay: jest.fn(),
  applyRegionColors: jest.fn(),
  loadRegionsJson: jest.fn(),
};

export const mockResetForScope = jest.fn();
export const mockShowMessage = jest.fn();

export const ctx: {
  _seg: IRegion | undefined;
  currentSegmentIndex: number;
  currentstep: string;
  [k: string]: unknown;
} = {
  _seg: threeRegions[0],
  currentSegmentIndex: 0,
  currentstep: 'step-sena',
  passage: { id: 'p1', type: 'passage' },
  playerMediafile: { id: 'm1', type: 'mediafile' },
  mediafileId: 'm1',
  rowData: [],
  section: { id: 's1', type: 'section' },
  setPlaying: jest.fn(),
  setRecording: jest.fn(),
  forceRefresh: jest.fn(),
  getCurrentSegment: jest.fn(() => ctx._seg),
  isBoldWorkflow: false,
  carefulSpeechSegParams: {},
  setCarefulSpeechSegParams: jest.fn(),
  setStepComplete: jest.fn().mockResolvedValue(undefined),
  stepComplete: jest.fn(() => false),
  setCurrentSegment: jest.fn((region: IRegion) => {
    ctx._seg = region;
    ctx.currentSegmentIndex += 1;
  }),
};

jest.mock('../../context/usePassageDetailContext', () => () => ctx);

jest.mock('./carefulSpeech/useGuidedPhraseSegments', () => ({
  useGuidedPhraseSegments: () => ({
    phraseSegs: { mediaId: '', segments: '[]' },
    setPhraseSegsForCurrentMedia: jest.fn(),
    bootstrapped: true,
    ensureSegments: jest.fn().mockResolvedValue(true),
    resetForScope: mockResetForScope,
    resegmentWithParams: jest.fn().mockResolvedValue(false),
    resetToDefaultSegments: jest.fn().mockResolvedValue(false),
    persistPhraseSegments: jest.fn().mockResolvedValue(undefined),
  }),
}));

jest.mock('../../utils/namedSegments', () => {
  const actual = jest.requireActual('../../utils/namedSegments');
  return { ...actual, getSortedRegions: jest.fn(() => harness.regions) };
});
jest.mock('../../hoc/SnackBar', () => ({
  useSnackBar: () => ({ showMessage: mockShowMessage }),
}));

jest.mock('./carefulSpeech/carefulSpeechCompletion', () => {
  const actual = jest.requireActual('./carefulSpeech/carefulSpeechCompletion');
  return {
    ...actual,
    getCompletedClauseIndices: jest.fn(() => harness.completed),
    getRecordingForClause: jest.fn(() => harness.recordingRow),
  };
});

jest.mock('../../crud', () => ({
  ArtifactTypeSlug: { PhraseBackTranslation: 'phrase-back-translation' },
  remoteIdGuid: jest.fn((_t: string, id: string) => id),
  useArtifactType: () => ({ getTypeId: () => 'art1' }),
  useStepTool: (step: string) => ({ settings: stepSettings[step] ?? {} }),
}));
jest.mock('../../crud/related', () => ({ related: () => 'p1' }));
jest.mock('../../utils/useStepPermission', () => ({
  useStepPermissions: () => ({ canDoSectionStep: () => true }),
}));
// Echo the postfix the config built, so a spec can see what the take would be
// named. Real signature: (passage, plan, memory, artifactType, offline, postfix).
jest.mock('../../utils/passageDefaultFilename', () => ({
  passageDefaultFilename: (...args: unknown[]) =>
    `GEN001_014-019${args[5]}_plan`,
}));
jest.mock('../../selector', () => ({
  sharedSelector: jest.fn(),
  mediaTabSelector: jest.fn(),
  mediaTitleSelector: jest.fn(),
}));
jest.mock('react-redux', () => ({
  useSelector: () => ({
    uploadFailed: 'Upload Failed!',
    pendingUploadRetryOne: 'Retry',
  }),
  shallowEqual: jest.fn(),
}));
jest.mock('../../context/useGlobal', () => ({
  useGlobal: (key: string) =>
    key === 'memory'
      ? [
          { keyMap: {}, update: jest.fn().mockResolvedValue(undefined) },
          jest.fn(),
        ]
      : [undefined, jest.fn()],
}));
jest.mock('../../context/UnsavedContext', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  return {
    UnsavedContext: ReactActual.createContext({
      state: {
        startSave: jest.fn(),
        waitForSave: jest.fn().mockResolvedValue(undefined),
      },
    }),
  };
});
jest.mock('../../hoc/useOrbitData', () => ({
  useOrbitData: () => [
    { id: 'm1', type: 'mediafile', attributes: { versionNumber: 1 } },
  ],
}));

jest.mock('./PassageDetailPlayer', () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => {
    const ref = props.controlsRef as { current: unknown } | undefined;
    if (ref) ref.current = stubControls;
    harness.onSegment = props.onSegment as typeof harness.onSegment;
    return <div data-testid="player" />;
  },
}));

// The real controls render, so specs can use what the user sees; their props
// are kept too for the older specs that read them.
jest.mock('./carefulSpeech/CarefulSpeechControls', () => {
  const Actual = (
    jest.requireActual('./carefulSpeech/CarefulSpeechControls') as {
      default: ComponentType<Record<string, unknown>>;
    }
  ).default;
  const MockCarefulSpeechControls = (props: Record<string, unknown>) => {
    harness.controlsProps = props;
    return <Actual {...props} />;
  };
  MockCarefulSpeechControls.displayName = 'MockCarefulSpeechControls';
  return { __esModule: true, default: MockCarefulSpeechControls };
});
jest.mock('../MediaRecord', () => ({
  __esModule: true,
  default: () => <div data-testid="media-record" />,
}));
// The control barrel pulls in react-localization (ESM); only Button is used.
jest.mock('../../control', () => ({
  Button: ({
    children,
    id,
    onClick,
    disabled,
  }: {
    children: ReactNode;
    id?: string;
    onClick?: () => void;
    disabled?: boolean;
  }) => (
    <button type="button" id={id} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
}));

// imported after the mocks so the component picks them up
import { PassageDetailGuidedPhraseRecord } from './PassageDetailGuidedPhraseRecord';
import { phraseBackTranslateConfig } from './guidedPhraseRecord/types';
import { ArtifactTypeSlug } from '../../crud/artifactTypeSlug';
import { NamedRegions } from '../../utils/namedSegments';

const config = phraseBackTranslateConfig(
  ArtifactTypeSlug.PhraseBackTranslation,
  NamedRegions.BackTranslation
);

export const strings = {
  allComplete: 'All segments recorded',
  unitLabel: 'Segment: {0}',
  clearRecording: 'Clear',
  combineWithNext: 'Combine',
  fewerUnits: 'Fewer',
  moreUnits: 'More',
  nextUnit: 'Next',
  splitUnit: 'Split',
  speaker: 'Speaker',
  startRecording: 'Start',
  undo: 'Undo',
  noStepLanguage: 'Configure a language',
};

export const ui = () => (
  <PassageDetailGuidedPhraseRecord config={config} controlStrings={strings} />
);

export const mountAndSettle = async () => {
  const utils = render(ui());
  await waitFor(() => {
    if (!harness.controlsProps) throw new Error('controls not rendered yet');
  });
  return utils;
};

/** Put every mock back to a fresh three-segment Sena step. */
export const resetHarness = () => {
  harness.regions = threeRegions;
  harness.completed = new Set<number>();
  harness.recordingRow = undefined;
  harness.controlsProps = undefined;
  harness.onSegment = undefined;
  ctx._seg = threeRegions[0];
  ctx.currentSegmentIndex = 0;
  ctx.currentstep = 'step-sena';
  jest.clearAllMocks();
  stubControls.isReady.mockReturnValue(true);
  stubControls.isPlaying.mockReturnValue(false);
  stubControls.gotoTime.mockResolvedValue(undefined);
};
