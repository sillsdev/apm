import { act, cleanup, render, waitFor } from '@testing-library/react';
import { IRegion } from '../../crud/useWavesurferRegions';

/**
 * TT-7733 - Fewer Segments can leave Phrase Back Translate with no segment at
 * all. Start Recording must not open the recorder then: it warns instead.
 */
const someRegions: IRegion[] = [
  { start: 0, end: 10, label: '' },
  { start: 10, end: 20, label: '' },
];
let regions: IRegion[] = someRegions;
const mockShowMessage = jest.fn();

let mockCompleted = new Set<number>();
let controlsProps: Record<string, unknown> | undefined;
let mockRecordingRow:
  | { mediafile: { id: string; attributes?: Record<string, unknown> } }
  | undefined;

/** Step settings by step id: two PBT steps, different languages. */
const stepSettings: Record<string, Record<string, unknown>> = {
  'step-sena': { artifactTypeId: 'art1', language: 'Sena|seh' },
  'step-hebrew': { artifactTypeId: 'art1', language: 'Hebrew|he' },
};

const stubControls = {
  isReady: jest.fn(() => true),
  isPlaying: jest.fn(() => false),
  gotoTime: jest.fn().mockResolvedValue(undefined),
  setPlay: jest.fn(),
  applyRegionColors: jest.fn(),
  loadRegionsJson: jest.fn(),
};

const ctx: {
  _seg: IRegion | undefined;
  currentSegmentIndex: number;
  currentstep: string;
  [k: string]: unknown;
} = {
  _seg: regions[0],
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

const mockResetForScope = jest.fn();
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
  return { ...actual, getSortedRegions: jest.fn(() => regions) };
});
jest.mock('../../hoc/SnackBar', () => ({
  useSnackBar: () => ({ showMessage: mockShowMessage }),
}));

jest.mock('./carefulSpeech/carefulSpeechCompletion', () => {
  const actual = jest.requireActual('./carefulSpeech/carefulSpeechCompletion');
  return {
    ...actual,
    getCompletedClauseIndices: jest.fn(() => mockCompleted),
    getRecordingForClause: jest.fn(() => mockRecordingRow),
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
    return <div data-testid="player" />;
  },
}));

jest.mock('./carefulSpeech/CarefulSpeechControls', () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => {
    controlsProps = props;
    return <div data-testid="controls" />;
  },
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

const strings = {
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
  noUnits: 'There are no segments to record.',
};

const ui = () => (
  <PassageDetailGuidedPhraseRecord config={config} controlStrings={strings} />
);

const mountAndSettle = async () => {
  const utils = render(ui());
  await waitFor(() => expect(controlsProps).toBeDefined());
  return utils;
};

beforeEach(() => {
  mockCompleted = new Set<number>();
  controlsProps = undefined;
  mockRecordingRow = undefined;
  regions = someRegions;
  ctx._seg = regions[0];
  ctx.currentSegmentIndex = 0;
  ctx.currentstep = 'step-sena';
  jest.clearAllMocks();
  stubControls.isReady.mockReturnValue(true);
  stubControls.isPlaying.mockReturnValue(false);
  stubControls.gotoTime.mockResolvedValue(undefined);
});

afterEach(() => cleanup());

describe('PassageDetailGuidedPhraseRecord - no segments (TT-7733)', () => {
  it('warns and does not start recording when there is no segment', async () => {
    regions = [];
    await mountAndSettle();

    await act(async () => {
      (controlsProps?.onStartRecording as () => void)();
    });

    expect(mockShowMessage).toHaveBeenCalledWith(
      'There are no segments to record.'
    );
    expect(controlsProps?.recordingPassStarted).toBe(false);
    expect(controlsProps?.showRecorder).toBe(false);
  });

  it('starts recording when there is a segment', async () => {
    await mountAndSettle();

    await act(async () => {
      (controlsProps?.onStartRecording as () => void)();
    });

    expect(mockShowMessage).not.toHaveBeenCalled();
    await waitFor(() => expect(controlsProps?.recordingPassStarted).toBe(true));
  });
});
