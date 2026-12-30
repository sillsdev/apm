/// <reference types="jest" />
import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { RecordTransformBuilder } from '@orbit/records';
import type { SizePackage } from '../useSizeLimit';

const mockSetStepComplete = jest.fn().mockResolvedValue(undefined);
const mockStepComplete = jest.fn((_stepId: string) => false);
const mockMemoryUpdate = jest.fn().mockResolvedValue(undefined);
const mockStartRecording = jest.fn().mockResolvedValue(undefined);
const mockIsAutosavePending = jest.fn();
const mockClearPendingUploads = jest.fn();
const mockClearUnversioned = jest.fn();
const mockSetSaveOnLeave = jest.fn();
const mockNavigate = jest.fn();
// Output artifact slugs linked to the take that survives a reset; null = none survives.
const mockSurvivingOutputs = jest.fn(
  (_passageId: string, _removedId: string): ReadonlySet<string> | null => null
);
const mockCanDoVernacular = jest.fn(() => true);

const PENDING_WARN_TEXT =
  'A recording for this passage is already pending upload. Recording it again will replace the existing pending recording. Do you want to continue?';

const CLEAR_ARGS = [expect.anything(), 'plan1', 'p1'];
// Pending upload rows store server ids, not the local ids the step holds.
const REMOTE_IDS: Record<string, string> = { plan1: '101', p1: '201' };

let capturedPlayerProps: {
  onAudioChange?: (audio: Blob | null) => void;
  onSizeChange?: (size: SizePackage) => void;
  allowRecord?: boolean;
  showCut?: boolean;
  showTrash?: boolean;
} | null = null;

let capturedSaveProps: {
  enabled?: boolean;
  onStored: (blob: Blob, mediaId: string) => void;
} | null = null;

let capturedUploaderProps: {
  finish?: (mediaRemoteIds?: string[]) => Promise<void>;
} | null = null;

const linkedSharedResource = {
  id: 'sr1',
  type: 'sharedresource',
  relationships: {
    passage: { data: { type: 'passage', id: 'source-p' } },
  },
};

const sourceOwnedSharedResource = {
  id: 'sr1',
  type: 'sharedresource',
  relationships: {
    passage: { data: { type: 'passage', id: 'p1' } },
  },
};

const passageDetailCtx = {
  passage: { id: 'p1', type: 'passage' },
  sharedResource: undefined as unknown,
  mediafileId: 'mf1',
  recording: false,
  currentstep: 'step-record',
  isBoldWorkflow: true,
  setStepComplete: mockSetStepComplete,
  stepComplete: mockStepComplete,
  orgWorkflowSteps: [
    ['step-record', 1, 'record'],
    ['step-careful', 2, 'carefulSpeech'],
    ['step-done', 3, 'done'],
  ].map(([id, sequencenum, tool]) => ({
    id,
    attributes: { sequencenum, tool: JSON.stringify({ tool }) },
  })),
};

jest.mock(
  '../../context/usePassageDetailContext',
  () => () => passageDetailCtx
);

// The real player needs wavesurfer.js, whose ESM-only dist files jest can't load.
jest.mock('../AudioPlayer', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const MockAudioPlayer = ReactActual.forwardRef(
    (
      props: {
        onAudioChange?: (audio: Blob | null) => void;
        onSizeChange?: (size: SizePackage) => void;
      },
      ref
    ) => {
      capturedPlayerProps = props;
      ReactActual.useImperativeHandle(ref, () => ({
        startRecording: mockStartRecording,
        setTime: jest.fn(),
      }));
      return <div data-testid="audio-player" />;
    }
  );
  MockAudioPlayer.displayName = 'MockAudioPlayer';
  return {
    __esModule: true,
    AudioPlayer: MockAudioPlayer,
  };
});

jest.mock('./usePassageAudioSave', () => ({
  usePassageAudioSave: (props: {
    enabled?: boolean;
    onStored: (blob: Blob, mediaId: string) => void;
  }) => {
    capturedSaveProps = props;
    return {
      save: jest.fn().mockResolvedValue(undefined),
      saving: false,
    };
  },
}));

jest.mock(
  '../Uploader',
  () =>
    function MockUploader(props: {
      isOpen?: boolean;
      finish?: (mediaRemoteIds?: string[]) => Promise<void>;
    }) {
      capturedUploaderProps = props;
      return props.isOpen ? <div data-testid="uploader-open" /> : null;
    }
);
jest.mock('../AlertDialog', () => ({
  __esModule: true,
  default: (props: {
    text: string;
    yesResponse: () => void;
    noResponse: () => void;
  }) => (
    <div data-testid="pending-warn-confirm">
      <span>{props.text}</span>
      <button id="alertYes" type="button" onClick={props.yesResponse}>
        Yes
      </button>
      <button id="alertNo" type="button" onClick={props.noResponse}>
        No
      </button>
    </div>
  ),
}));
jest.mock('../../hoc/BigDialog', () => () => null);
jest.mock('../AudioTab/VersionDlg', () => () => null);
// Recording needs a speaker, so name one as the real control would on load.
jest.mock('../SpeakerName', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const MockSpeakerName = (props: { onChange?: (name: string) => void }) => {
    ReactActual.useEffect(() => {
      props.onChange?.('Speaker');
    }, []);
    return null;
  };
  MockSpeakerName.displayName = 'MockSpeakerName';
  return {
    __esModule: true,
    default: MockSpeakerName,
  };
});
const mockVersionCount = jest.fn(() => 1);
jest.mock('../AudioTab/usePassageVersionAudioRows', () => ({
  usePassageVernacularVersionCount: () => 1,
}));
jest.mock('./useSurvivingTakeOutputs', () => ({
  useSurvivingTakeOutputs: () => ({
    outputsOfSurvivingTake: (passageId: string, removedId: string) =>
      mockSurvivingOutputs(passageId, removedId),
    transcriptionTypeOf: () => 'vernacular',
  }),
}));
jest.mock('../../control', () => ({
  Button: (props: {
    id?: string;
    children?: React.ReactNode;
    onClick?: () => void;
  }) =>
    props.id ? (
      <button id={props.id} type="button" onClick={props.onClick}>
        {props.children}
      </button>
    ) : null,
}));

// Desktop reads its pending queue from localStorage; web reads Upload Pending
// from the Local Media Blob store (ADR 0016), stubbed here.
const mockPlatform = { isElectron: true };
jest.mock('../../../api-variable', () => {
  const actual = jest.requireActual(
    '../../../api-variable'
  ) as typeof import('../../../api-variable');
  return {
    ...actual,
    get isElectron() {
      return mockPlatform.isElectron;
    },
  };
});
const mockHasUploadPendingForPassage = jest.fn();
const mockClearUploadPendingForPassage = jest.fn().mockResolvedValue(undefined);
const mockLogError = jest.fn();
jest.mock('../../utils/logErrorService', () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
  Severity: { info: 0, error: 1, retry: 2 },
}));
jest.mock('../../utils/infoMsg', () => ({
  infoMsg: (e: Error, msg: string) => msg,
}));
jest.mock('../../store/upload/uploadPendingBlobs', () => ({
  hasUploadPendingForPassage: (...args: unknown[]) =>
    mockHasUploadPendingForPassage(...args),
  clearUploadPendingForPassage: (...args: unknown[]) =>
    mockClearUploadPendingForPassage(...args),
}));

jest.mock('../../context/useGlobal', () => ({
  useGlobal: (key: string) => {
    if (key === 'memory') {
      const keyMap = {
        idToKey: (_table: string, _key: string, id: string) => REMOTE_IDS[id],
      };
      return [{ keyMap, update: mockMemoryUpdate }, jest.fn()];
    }
    if (key === 'plan') return ['plan1', jest.fn()];
    if (key === 'project') return ['proj1', jest.fn()];
    if (key === 'errorReporter') return [jest.fn(), jest.fn()];
    if (key === 'importexportBusy') return [false, jest.fn()];
    return [undefined, jest.fn()];
  },
  useGetGlobal: () => () => undefined,
}));

jest.mock('../../context/UnsavedContext', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  return {
    UnsavedContext: ReactActual.createContext({
      state: {
        startSave: jest.fn(),
        saveCompleted: jest.fn(),
        toolChanged: jest.fn(),
        toolsChanged: 0,
        saveRequested: jest.fn(() => false),
        clearRequested: jest.fn(() => false),
        clearCompleted: jest.fn(),
        waitForSave: jest.fn(),
        setSaveOnLeave: mockSetSaveOnLeave,
      },
    }),
  };
});

jest.mock('../../crud', () => ({
  getVernacularMediaRec: jest.fn(() => undefined),
  related: jest.fn(
    (
      rec: {
        relationships?: { passage?: { data?: { id?: string } } };
      } | null,
      rel: string
    ) => {
      if (!rec) return undefined;
      if (rel === 'passage') {
        return rec.relationships?.passage?.data?.id;
      }
      return 's1';
    }
  ),
  remoteIdGuid: jest.fn((_t: string, id: string) => id),
  unversionedReplacementRecords: jest.fn(() => []),
  useClearUnversionedReplacements: () => mockClearUnversioned,
  MediaSt: { FETCHED: 'FETCHED', ERROR: 'ERROR' },
  useFetchMediaUrl: () => ({
    fetchMediaUrl: jest.fn(),
    mediaState: { id: 'mf1', status: 'FETCHED' },
  }),
}));

jest.mock('../../crud/autosaveMedia', () => ({
  isAutosaveMedia: () => false,
  isAutosavePending: mockIsAutosavePending,
}));

jest.mock('../../store/upload/pendingMediaUploads', () => ({
  ...jest.requireActual<
    typeof import('../../store/upload/pendingMediaUploads')
  >('../../store/upload/pendingMediaUploads'),
  clearPendingUploads: mockClearPendingUploads,
}));

jest.mock('../../crud/useStepTool', () => ({
  ...jest.requireActual('../../crud/useStepTool'),
  useStepTool: () => ({ settings: {} }),
}));

jest.mock('../../crud/useWavRecorder', () => ({
  parseRecordCaptureAudioProcessing: () => ({
    echoCancellation: false,
    noiseSuppression: false,
  }),
  parseRecordSaveAsWav: () => false,
}));

jest.mock('../../utils/useStepPermission', () => ({
  useStepPermissions: () => ({
    canDoVernacular: () => mockCanDoVernacular(),
  }),
}));

jest.mock('../../utils', () => ({
  loadBlobAsync: jest.fn().mockResolvedValue(undefined),
  useMyNavigate: () => mockNavigate,
}));

jest.mock('react-router-dom', () => ({
  useLocation: () => ({ pathname: '/detail/prj1/p1', key: 'default' }),
}));

jest.mock('../../selector', () => ({
  sharedSelector: jest.fn(() => ({
    loadFromFile: 'Load',
    save: 'Save',
    NoSaveWoMedia: 'No save',
    versionHistory: 'Versions',
  })),
  mediaTabSelector: jest.fn(() => ({
    pendingUploadExistsWarn: PENDING_WARN_TEXT,
  })),
  wsAudioPlayerSelector: jest.fn(() => ({
    record: 'Record [{0}]',
    stopTip: 'Stop [{0}]',
    pauseTip: 'Pause [{0}]',
  })),
  passageRecordSelector: jest.fn(() => ({
    toobig: 'Too big {0}MB/{1}MB',
    toobigwarn: 'Near {0}/{1}MB',
  })),
  audioReplaceSelector: jest.fn(() => ({
    replaceAi: 'Replace (AI)',
    resumeReplaceAi: 'Resume Replace (AI)',
    saveFirst: 'Save first?',
  })),
}));

jest.mock('../../hoc/useOrbitData', () => {
  const empty: unknown[] = [];
  return { useOrbitData: () => empty };
});

// Replace (AI) pulls in the audio AI client; these tests never open it.
jest.mock('./ReplaceAudio', () => () => null);

jest.mock('react-redux', () => ({
  useSelector: jest.fn((sel: (s: unknown) => unknown) =>
    sel({ books: { bookData: [] } })
  ),
  shallowEqual: jest.fn(),
}));

jest.mock('../../hoc/SnackBar', () => ({
  useSnackBar: () => ({ showMessage: jest.fn() }),
}));

import { UploadType } from '../UploadType';
import {
  appendPendingMediaUpload,
  type PendingUploadMediaRecord,
} from '../../store/upload/pendingMediaUploads';
import { PassageDetailRecord } from './PassageDetailRecord';

const renderRecord = () => render(<PassageDetailRecord />);

/** The new take is stored (saved, or kept on this device) as `mediaId`. */
const storeTake = (mediaId: string) =>
  act(() => {
    capturedSaveProps!.onStored(new Blob(['take']), mediaId);
  });

const recordButton = () =>
  document.querySelector<HTMLElement>('[aria-label="record"]');

const seedPendingForCurrentPassage = () => {
  appendPendingMediaUpload({
    localAbsolutePath: '/pending/luke.mp3',
    fileSize: 100,
    uploadType: UploadType.Media,
    record: {
      planId: REMOTE_IDS.plan1,
      versionNumber: 1,
      originalFile: 'luke.mp3',
      contentType: 'audio/mpeg',
      artifactTypeId: '',
      passageId: REMOTE_IDS.p1,
      userId: 'user-1',
      recordedbyUserId: 'user-1',
      sourceMediaId: '',
      sourceSegments: '{}',
    } as PendingUploadMediaRecord,
  });
};

const resetState = () => {
  jest.clearAllMocks();
  localStorage.clear();
  mockPlatform.isElectron = true;
  mockHasUploadPendingForPassage.mockResolvedValue(false);
  mockClearUploadPendingForPassage.mockResolvedValue(undefined);
  capturedPlayerProps = null;
  capturedSaveProps = null;
  capturedUploaderProps = null;
  mockStepComplete.mockReturnValue(false);
  mockSurvivingOutputs.mockReturnValue(null);
  mockCanDoVernacular.mockReturnValue(true);
  passageDetailCtx.isBoldWorkflow = true;
  passageDetailCtx.mediafileId = 'mf1';
  passageDetailCtx.currentstep = 'step-record';
  passageDetailCtx.sharedResource = undefined;
};

describe('PassageDetailRecord BOLD step completion', () => {
  beforeEach(resetState);

  it('completes the step when audio changes when BOLD', () => {
    renderRecord();
    expect(capturedPlayerProps).not.toBeNull();

    act(() => {
      capturedPlayerProps!.onAudioChange!(new Blob(['audio']));
    });

    expect(mockSetStepComplete).toHaveBeenCalledWith('step-record', true);
  });

  it('does not complete the step when audio changes when not BOLD', () => {
    passageDetailCtx.isBoldWorkflow = false;
    renderRecord();

    act(() => {
      capturedPlayerProps!.onAudioChange!(new Blob(['audio']));
    });

    expect(mockSetStepComplete).not.toHaveBeenCalled();
  });

  it('does not complete a step that is already complete', () => {
    mockStepComplete.mockReturnValue(true);
    renderRecord();

    act(() => {
      capturedPlayerProps!.onAudioChange!(new Blob(['audio']));
    });

    expect(mockSetStepComplete).not.toHaveBeenCalled();
  });

  it('completes the step and clears pending uploads after Load File uploads media', async () => {
    renderRecord();

    await act(async () => {
      await capturedUploaderProps!.finish!(['new-media-id']);
    });

    expect(mockSetStepComplete).toHaveBeenCalledWith('step-record', true);
    expect(mockClearPendingUploads).toHaveBeenCalledWith(
      ...CLEAR_ARGS,
      undefined,
      { keep: ['new-media-id'] }
    );
  });

  it('does not complete the step when Load File uploads nothing', async () => {
    renderRecord();

    await act(async () => {
      await capturedUploaderProps!.finish!([]);
    });

    expect(mockSetStepComplete).not.toHaveBeenCalled();
    expect(mockClearPendingUploads).not.toHaveBeenCalled();
  });

  it('marks step incomplete and deletes mediafile when recording cleared', async () => {
    renderRecord();

    act(() => {
      capturedPlayerProps!.onAudioChange!(null);
    });

    expect(mockClearPendingUploads).toHaveBeenCalledWith(
      ...CLEAR_ARGS,
      mockIsAutosavePending,
      undefined
    );
    expect(mockSetStepComplete).toHaveBeenCalledWith('step-record', false);
    const updateFn = mockMemoryUpdate.mock.calls[0][0] as (
      tr: RecordTransformBuilder
    ) => unknown;
    const mockTr = {
      removeRecord: jest.fn().mockReturnValue({
        toOperation: () => ({ op: 'remove' }),
      }),
    };
    updateFn(mockTr as unknown as RecordTransformBuilder);
    expect(mockTr.removeRecord).toHaveBeenCalledWith({
      type: 'mediafile',
      id: 'mf1',
    });
  });

  it('marks a complete Careful speech step incomplete when the source recording is cleared (TT-7461)', () => {
    mockStepComplete.mockImplementation(
      (stepId: string) => stepId !== 'step-done'
    );
    renderRecord();

    act(() => {
      capturedPlayerProps!.onAudioChange!(null);
    });

    expect(mockSetStepComplete).toHaveBeenCalledWith('step-careful', false);
    expect(mockSetStepComplete).not.toHaveBeenCalledWith('step-done', false);
  });

  it('clears a dependent step when the surviving older take lacks its data (review A)', () => {
    mockStepComplete.mockImplementation(
      (stepId: string) => stepId !== 'step-done'
    );
    mockSurvivingOutputs.mockReturnValue(new Set<string>());
    renderRecord();

    act(() => {
      capturedPlayerProps!.onAudioChange!(null);
    });

    expect(mockSetStepComplete).toHaveBeenCalledWith('step-careful', false);
  });

  it('keeps dependent steps complete when the surviving older take has their data', () => {
    mockStepComplete.mockImplementation(
      (stepId: string) => stepId !== 'step-done'
    );
    mockSurvivingOutputs.mockReturnValue(new Set(['carefulspeech']));
    renderRecord();

    act(() => {
      capturedPlayerProps!.onAudioChange!(null);
    });

    // The surviving take is the one left once the cleared take is gone.
    expect(mockSurvivingOutputs.mock.calls[0]?.[1]).toBe('mf1');
    expect(mockSetStepComplete).toHaveBeenCalledWith('step-record', false);
    expect(mockSetStepComplete).not.toHaveBeenCalledWith('step-careful', false);
  });

  it('leaves dependent steps alone when the source recording is cleared outside BOLD', () => {
    passageDetailCtx.isBoldWorkflow = false;
    mockStepComplete.mockReturnValue(true);
    renderRecord();

    act(() => {
      capturedPlayerProps!.onAudioChange!(null);
    });

    expect(mockSetStepComplete).not.toHaveBeenCalled();
  });
});

describe('PassageDetailRecord unversioned replacements', () => {
  beforeEach(resetState);

  it('clears them once a recording is stored', () => {
    renderRecord();
    expect(mockClearUnversioned).not.toHaveBeenCalled();

    storeTake('555');

    expect(mockClearUnversioned).toHaveBeenCalledWith('p1');
  });

  it('clears them after Load File uploads a file, but not when it uploads nothing', async () => {
    renderRecord();

    await act(async () => {
      await capturedUploaderProps!.finish!([]);
    });
    expect(mockClearUnversioned).not.toHaveBeenCalled();

    await act(async () => {
      await capturedUploaderProps!.finish!(['new-media-id']);
    });
    expect(mockClearUnversioned).toHaveBeenCalledWith('p1');
  });
});

describe('PassageDetailRecord save on leave', () => {
  beforeEach(resetState);

  it('is not saved on leave while it has no audio to save', () => {
    renderRecord();

    expect(mockSetSaveOnLeave).toHaveBeenLastCalledWith('RecordTool', false);
  });

  it('is saved on leave once the audio changes', () => {
    renderRecord();

    act(() => {
      capturedPlayerProps!.onAudioChange!(new Blob(['audio']));
    });

    expect(mockSetSaveOnLeave).toHaveBeenLastCalledWith('RecordTool', true);
  });

  it('stops being saved on leave when it unmounts', () => {
    const { unmount } = renderRecord();
    act(() => {
      capturedPlayerProps!.onAudioChange!(new Blob(['audio']));
    });

    unmount();

    expect(mockSetSaveOnLeave).toHaveBeenLastCalledWith('RecordTool', false);
  });
});

describe('PassageDetailRecord linked note play-only (TT-5873)', () => {
  beforeEach(resetState);

  it('keeps Load File and recording enabled on the source note', async () => {
    passageDetailCtx.sharedResource = sourceOwnedSharedResource;
    renderRecord();

    await waitFor(() => {
      expect(document.getElementById('pdRecordLoadFile')).not.toBeNull();
      expect(recordButton()).not.toBeNull();
    });
    expect(
      document.querySelector('[data-testid="audio-player"]')
    ).not.toBeNull();
  });

  it('disables Load File and recording on a linked note while keeping playback', async () => {
    // Versions only shows outside BOLD when there are several versions.
    passageDetailCtx.isBoldWorkflow = false;
    mockVersionCount.mockReturnValue(2);
    passageDetailCtx.sharedResource = linkedSharedResource;
    renderRecord();

    await waitFor(() => {
      expect(capturedPlayerProps).not.toBeNull();
    });
    expect(document.getElementById('pdRecordLoadFile')).toBeNull();
    expect(recordButton()).toBeNull();
    expect(document.getElementById('pdRecordVersions')).toBeNull();
    expect(capturedPlayerProps).toMatchObject({
      allowRecord: false,
      showCut: false,
      showTrash: false,
    });
    expect(
      document.querySelector('[data-testid="audio-player"]')
    ).not.toBeNull();
  });
});

describe('PassageDetailRecord reset permission', () => {
  beforeEach(resetState);

  it('offers Reset Audio to a user who can record', () => {
    renderRecord();
    expect(capturedPlayerProps!.showTrash).toBe(true);
  });

  it('does not offer Reset Audio to a user who can only play the recording', () => {
    mockCanDoVernacular.mockReturnValue(false);
    renderRecord();
    expect(capturedPlayerProps!.showTrash).toBe(false);
  });

  it('changes no step and deletes nothing when a play-only user clears the audio', () => {
    mockCanDoVernacular.mockReturnValue(false);
    mockStepComplete.mockReturnValue(true);
    renderRecord();

    act(() => {
      capturedPlayerProps!.onAudioChange!(null);
    });

    expect(mockSetStepComplete).not.toHaveBeenCalled();
    expect(mockMemoryUpdate).not.toHaveBeenCalled();
  });
});

describe('PassageDetailRecord pending upload warn (TT-7366)', () => {
  beforeEach(resetState);

  it('opens Load File immediately when there is no pending upload', async () => {
    renderRecord();
    await act(async () => {
      document.getElementById('pdRecordLoadFile')?.click();
    });
    expect(
      document.querySelector('[data-testid="pending-warn-confirm"]')
    ).toBeNull();
    expect(
      document.querySelector('[data-testid="uploader-open"]')
    ).not.toBeNull();
    expect(mockClearPendingUploads).not.toHaveBeenCalled();
  });

  it('warns on Load File when a pending upload exists; No cancels; Yes opens Uploader and keeps pending', async () => {
    seedPendingForCurrentPassage();
    renderRecord();

    await act(async () => {
      document.getElementById('pdRecordLoadFile')?.click();
    });

    await waitFor(() => {
      expect(
        document.querySelector('[data-testid="pending-warn-confirm"]')
      ).not.toBeNull();
    });
    expect(document.body.textContent).toContain(PENDING_WARN_TEXT);
    expect(document.querySelector('[data-testid="uploader-open"]')).toBeNull();

    await act(async () => {
      document.getElementById('alertNo')?.click();
    });
    expect(document.querySelector('[data-testid="uploader-open"]')).toBeNull();
    expect(mockClearPendingUploads).not.toHaveBeenCalled();

    await act(async () => {
      document.getElementById('pdRecordLoadFile')?.click();
    });
    await waitFor(() => {
      expect(document.getElementById('alertYes')).not.toBeNull();
    });
    await act(async () => {
      document.getElementById('alertYes')?.click();
    });
    await waitFor(() => {
      expect(
        document.querySelector('[data-testid="uploader-open"]')
      ).not.toBeNull();
    });
    expect(mockClearPendingUploads).not.toHaveBeenCalled();
    expect(mockStartRecording).not.toHaveBeenCalled();
  });

  it('starts recording immediately when there is no pending upload', async () => {
    renderRecord();

    await act(async () => {
      recordButton()?.click();
    });

    expect(mockStartRecording).toHaveBeenCalledTimes(1);
    expect(
      document.querySelector('[data-testid="pending-warn-confirm"]')
    ).toBeNull();
  });

  it('warns before record start when pending exists; No blocks; Yes records and keeps pending', async () => {
    seedPendingForCurrentPassage();
    renderRecord();

    await act(async () => {
      recordButton()?.click();
    });
    await waitFor(() => {
      expect(document.getElementById('alertNo')).not.toBeNull();
    });
    expect(document.body.textContent).toContain(PENDING_WARN_TEXT);
    expect(mockStartRecording).not.toHaveBeenCalled();

    await act(async () => {
      document.getElementById('alertNo')?.click();
    });
    expect(mockStartRecording).not.toHaveBeenCalled();
    expect(mockClearPendingUploads).not.toHaveBeenCalled();

    await act(async () => {
      recordButton()?.click();
    });
    await waitFor(() => {
      expect(document.getElementById('alertYes')).not.toBeNull();
    });
    await act(async () => {
      document.getElementById('alertYes')?.click();
    });

    // TT-7904: the earlier take stays until the new one is stored, so a
    // cancelled recording or a failed save loses nothing.
    expect(mockClearPendingUploads).not.toHaveBeenCalled();
    expect(mockStartRecording).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-testid="uploader-open"]')).toBeNull();
  });

  it('drops the earlier pending take once the new recording is stored', async () => {
    seedPendingForCurrentPassage();
    renderRecord();
    await act(async () => {
      recordButton()?.click();
    });
    await waitFor(() => {
      expect(document.getElementById('alertYes')).not.toBeNull();
    });
    await act(async () => {
      document.getElementById('alertYes')?.click();
    });

    storeTake('555');

    expect(mockClearPendingUploads).toHaveBeenCalledTimes(1);
    expect(mockClearPendingUploads).toHaveBeenCalledWith(
      ...CLEAR_ARGS,
      undefined,
      { keep: ['555'] }
    );
  });

  it('drops earlier takes only for the first store after a recording starts', async () => {
    renderRecord();
    // A save with no new recording (e.g. an edit) keeps earlier takes.
    storeTake('500');
    expect(mockClearPendingUploads).not.toHaveBeenCalled();

    await act(async () => {
      recordButton()?.click();
    });
    storeTake('501');
    storeTake('502');

    expect(mockClearPendingUploads).toHaveBeenCalledTimes(1);
    expect(mockClearPendingUploads).toHaveBeenCalledWith(
      ...CLEAR_ARGS,
      undefined,
      { keep: ['501'] }
    );
  });

  it('a Load File import, not a later save, replaces the earlier takes', async () => {
    renderRecord();
    await act(async () => {
      recordButton()?.click();
    });
    await act(async () => {
      await capturedUploaderProps!.finish!(['600']);
    });
    storeTake('601');

    expect(mockClearPendingUploads).toHaveBeenCalledTimes(1);
    expect(mockClearPendingUploads).toHaveBeenCalledWith(
      ...CLEAR_ARGS,
      undefined,
      { keep: ['600'] }
    );
  });
});

describe('PassageDetailRecord pending upload warn on web', () => {
  beforeEach(() => {
    resetState();
    mockPlatform.isElectron = false;
  });

  afterAll(() => {
    mockPlatform.isElectron = true;
  });

  it('asks the Local Media Blob store, scoped to the project', async () => {
    mockHasUploadPendingForPassage.mockResolvedValue(false);
    renderRecord();

    await act(async () => {
      recordButton()?.click();
    });

    expect(mockStartRecording).toHaveBeenCalledTimes(1);
    expect(mockHasUploadPendingForPassage).toHaveBeenCalledWith('proj1', {
      planId: '101',
      passageId: '201',
      artifactTypeId: null,
    });
    expect(mockClearPendingUploads).not.toHaveBeenCalled();
  });

  it('ignores a localStorage pending row', async () => {
    mockHasUploadPendingForPassage.mockResolvedValue(false);
    seedPendingForCurrentPassage();
    renderRecord();

    await act(async () => {
      recordButton()?.click();
    });

    expect(mockStartRecording).toHaveBeenCalledTimes(1);
    expect(
      document.querySelector('[data-testid="pending-warn-confirm"]')
    ).toBeNull();
  });

  it('warns before record start when the passage has an Upload Pending blob', async () => {
    mockHasUploadPendingForPassage.mockResolvedValue(true);
    renderRecord();

    await act(async () => {
      recordButton()?.click();
    });
    await waitFor(() => {
      expect(document.getElementById('alertNo')).not.toBeNull();
    });
    expect(document.body.textContent).toContain(PENDING_WARN_TEXT);
    await act(async () => {
      document.getElementById('alertNo')?.click();
    });
    expect(mockStartRecording).not.toHaveBeenCalled();
  });

  it('keeps Upload Pending blobs until the new recording is stored', async () => {
    mockHasUploadPendingForPassage.mockResolvedValue(true);
    mockClearUploadPendingForPassage.mockResolvedValue(undefined);
    renderRecord();

    await act(async () => {
      recordButton()?.click();
    });
    await waitFor(() => {
      expect(document.getElementById('alertYes')).not.toBeNull();
    });
    await act(async () => {
      document.getElementById('alertYes')?.click();
    });

    expect(mockStartRecording).toHaveBeenCalledTimes(1);
    expect(mockClearUploadPendingForPassage).not.toHaveBeenCalled();

    // Offline, the new take is an Upload Pending blob too: its key is the
    // id of its local-only mediafile, and it must survive the clear.
    storeTake('new-key');

    expect(mockClearUploadPendingForPassage).toHaveBeenCalledWith(
      'proj1',
      {
        planId: '101',
        passageId: '201',
        artifactTypeId: null,
      },
      undefined,
      { keep: ['new-key'] }
    );
    expect(mockClearPendingUploads).not.toHaveBeenCalled();
  });

  it('allows recording when the store cannot be read', async () => {
    mockHasUploadPendingForPassage.mockRejectedValue(new Error('blocked'));
    renderRecord();

    await act(async () => {
      recordButton()?.click();
    });

    expect(mockStartRecording).toHaveBeenCalledTimes(1);
    expect(mockLogError).toHaveBeenCalled();
  });

  it('keeps the audio of a file imported offline and drops the take it replaces', async () => {
    // The passage's Upload Pending blobs. Offline, Load File saves the file
    // as `imported-key`, and its local-only mediafile id is that key.
    const pendingBlobs = new Set(['older-take', 'imported-key']);
    mockClearUploadPendingForPassage.mockImplementation(
      async (...args: unknown[]) => {
        const options = args[3] as { keep?: readonly string[] } | undefined;
        for (const key of [...pendingBlobs])
          if (!options?.keep?.includes(key)) pendingBlobs.delete(key);
      }
    );
    renderRecord();

    await act(async () => {
      await capturedUploaderProps!.finish!(['imported-key']);
    });

    await waitFor(() =>
      expect(mockClearUploadPendingForPassage).toHaveBeenCalled()
    );
    // Its only copy of the audio, for playback now and the upload later.
    expect([...pendingBlobs]).toEqual(['imported-key']);
  });
});

describe('PassageDetailRecord upload size', () => {
  beforeEach(resetState);

  it('shows the size error and stops the automatic save when the audio is over the limit', () => {
    renderRecord();
    expect(capturedSaveProps?.enabled).toBe(true);

    act(() => {
      capturedPlayerProps!.onSizeChange!({
        status: 'over',
        bytes: 2_500_000,
        limitMb: 2,
      });
    });

    expect(screen.getByText('Too big 2.50MB/2MB')).toBeInTheDocument();
    expect(capturedSaveProps?.enabled).toBe(false);
  });
});
