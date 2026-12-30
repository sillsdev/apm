/// <reference types="jest" />
import type { ComponentProps } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AudioPlayerProps } from '../AudioPlayer';
import type AddReplacementDialog from './AddReplacementDialog';
import type { Replacement } from '../../model';
import type {
  AiTask,
  IRequestAudio,
  IResumeAudio,
} from '../../utils/useAudioAi';
import { AudioAiError, AudioAiErrorCode } from '../../utils/audioAiError';

type DialogProps = ComponentProps<typeof AddReplacementDialog>;
type DialogResult = Parameters<DialogProps['onContinue']>[0];

const PASSAGE_ID = 'p1';
const SPEAKER = 'Ana';

const clip = (name: string) => new Blob([name], { type: 'audio/wav' });
const PASSAGE_AUDIO = clip('passage');
const AI_VERSION_AUDIO = clip('ai-version');
const UNVERSIONED_RENDERING = clip('unversioned-rendering');
const RENDERED_FILE = new File(['rendered'], 'rendered.wav', {
  type: 'audio/wav',
});
const mockComposedAudio = clip('composed');

// Each string is its own key, so the tests find text by key.
const mockStrings = new Proxy({}, { get: (_target, key) => String(key) });
const mockOnExit = jest.fn();
const mockOnExitCanceled = jest.fn();
const mockNavigate = jest.fn();
const mockShowMessage = jest.fn();
const mockSaveReplacement = jest.fn();
const mockUpdateReplacement = jest.fn();
const mockDeleteReplacement = jest.fn();
const mockDeleteUnversioned = jest.fn();
const mockDiscardRendering = jest.fn();
const mockClearUnversioned = jest.fn();
const mockUploadRecordings = jest.fn();
const mockSaveUnversioned = jest.fn();
const mockAssociate = jest.fn();
const mockAttachRendering = jest.fn();
const mockSaveRendering = jest.fn();
const mockRequestAudioAi = jest.fn();
const mockResumeAudioAi = jest.fn();
const mockSaveInfillingTask = jest.fn();
const mockPlayer = {
  updateSelection: jest.fn(),
  setTime: jest.fn(),
  resetZoom: jest.fn(),
};

let mockPassageAudio: Record<string, any>;
let mockRenderingUrl: string | undefined;
let mockRendering: Blob | undefined;
let mockFiles: Map<string, Blob>;
let mockUnversioned: Replacement[];
let mockVersioned: Replacement[];
let mockPlayerProps: AudioPlayerProps | null;
let mockDialogProps: DialogProps | null;
let mockStoredTask: AiTask | undefined;

// Each replacement clip runs one second longer than the span it replaces.
const mockCompose = async (_source: Blob, replacements: Replacement[]) => {
  const offsetMap = [...replacements]
    .sort((a, b) => a.selection.start - b.selection.start)
    .map(({ selection }, i) => ({
      composedStart: selection.start + i,
      composedEnd: selection.end + i + 1,
      offset: i + 1,
    }));
  const highlights = offsetMap.map((m) => ({
    start: m.composedStart,
    end: m.composedEnd,
    color: 'orange',
  }));
  return { blob: mockComposedAudio, highlights, offsetMap };
};

// The real player needs wavesurfer.js, whose ESM-only dist files jest can't load.
jest.mock('../AudioPlayer', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const MockAudioPlayer = ReactActual.forwardRef(
    (props: AudioPlayerProps, ref) => {
      mockPlayerProps = props;
      ReactActual.useImperativeHandle(ref, () => mockPlayer);
      return null;
    }
  );
  MockAudioPlayer.displayName = 'MockAudioPlayer';
  return { AudioPlayer: MockAudioPlayer };
});

jest.mock('./AddReplacementDialog', () => ({
  __esModule: true,
  default: (props: DialogProps) => {
    mockDialogProps = props;
    return <div data-testid="replacement-dialog" />;
  },
}));

jest.mock('react-redux', () => ({
  useSelector: (selector: (state: unknown) => unknown) => selector({}),
  shallowEqual: jest.fn(),
}));

jest.mock('../../selector', () => ({
  audioReplaceSelector: () => mockStrings,
  mainSelector: () => mockStrings,
  mediaTitleSelector: () => mockStrings,
  sharedSelector: () => mockStrings,
}));

jest.mock('../../context/usePassageDetailContext', () => {
  const context = { setHideOverlay: () => {} };
  return () => context;
});

// The app's busy screen and its message are globals the page sets.
let mockGlobals: Record<string, unknown>;
jest.mock('../../context/useGlobal', () => {
  const memory = { keyMap: {} };
  return {
    useGlobal: (key: string) => [
      key === 'memory' ? memory : mockGlobals[key],
      (value: unknown) => {
        mockGlobals[key] = value;
      },
    ],
    useGetGlobal: () => (key: string) => mockGlobals[key],
  };
});

jest.mock('../../hoc/SnackBar', () => ({
  useSnackBar: () => ({ showMessage: mockShowMessage }),
  AlertSeverity: { Error: 'error' },
}));

jest.mock('../../hoc/useOrbitData', () => ({ useOrbitData: () => [] }));

jest.mock('../../crud', () => ({
  getVernacularMediaRec: () => mockPassageAudio,
  originalReplacementIds: () => [],
  related: (rec: Record<string, any> | undefined, name: string) =>
    rec?.rel?.[name],
  unversionedRenderingUrl: () => mockRenderingUrl,
  unversionedReplacements: async () => mockUnversioned,
  useAssociateReplacementsWithVersion: () => mockAssociate,
  useAttachRendering: () => mockAttachRendering,
  useClearUnversionedReplacements: () => mockClearUnversioned,
  useDeleteReplacement: () => mockDeleteReplacement,
  useDeleteUnversionedReplacements: () => mockDeleteUnversioned,
  useDiscardUnversionedRendering: () => mockDiscardRendering,
  useLoadMediaBlob: () => async (mediaId: string) => mockFiles.get(mediaId),
  useSaveRendering: () => mockSaveRendering,
  useSaveReplacement: () => mockSaveReplacement,
  useSaveUnversionedReplacements: () => ({
    uploadRecordings: mockUploadRecordings,
    saveUnversionedReplacements: mockSaveUnversioned,
  }),
  useUnversionedRenderingBlob: () => async () => mockRendering,
  useUpdateReplacement: () => mockUpdateReplacement,
  versionReplacements: async () => mockVersioned,
}));

jest.mock('../../crud/tryFindRecord', () => ({ findRecord: () => undefined }));

jest.mock('../../crud/infillingTask', () => ({
  storedInfillingTask: () => mockStoredTask,
  useInfillingTaskSave: () => mockSaveInfillingTask,
}));

jest.mock('../../utils', () => ({
  blobToBase64: async () => 'data:audio/wav;base64,QUJD',
  useMobile: () => ({ isMobile: false }),
  useMyNavigate: () => mockNavigate,
}));

jest.mock('../../utils/audioUtils', () => ({
  composeReplacements: (source: Blob, replacements: Replacement[]) =>
    mockCompose(source, replacements),
  toWav: async (blob: Blob) => blob,
}));

jest.mock('../../utils/useAudioAi', () => ({
  AudioAiFunc: { infillingReplace: 'infilling' },
  useAudioAi: () => ({
    requestAudioAi: mockRequestAudioAi,
    resumeAudioAi: mockResumeAudioAi,
  }),
}));

import { ReplaceAudio } from './ReplaceAudio';

const replacement = (
  id: string,
  title: string,
  start: number,
  end: number,
  audio = clip(id)
): Replacement => ({
  id,
  title,
  note: '',
  name: SPEAKER,
  selection: { start, end },
  audio,
  versionId: null,
});

const INTRO = replacement('r1', 'Intro', 1, 2);
const VERSE = replacement('r2', 'Verse', 5, 6);

const withAiVersion = () => {
  mockPassageAudio.rel = { renderSourceMedia: 'mf0' };
  mockFiles.set('mf0', PASSAGE_AUDIO);
  mockFiles.set('mf1', AI_VERSION_AUDIO);
};

const withUnversionedRendering = () => {
  mockRenderingUrl = 'https://s3/rendering.wav';
  mockRendering = UNVERSIONED_RENDERING;
};

const renderPage = async (
  initialSelection: { start: number; end: number } | null = null
) => {
  const view = render(
    <ReplaceAudio
      passageId={PASSAGE_ID}
      speaker={SPEAKER}
      initialSelection={initialSelection}
      onExit={mockOnExit}
      onExitCanceled={mockOnExitCanceled}
    />
  );
  await waitFor(() => expect(mockPlayerProps?.audioSource).toBeDefined());
  return view;
};

const selectRange = (start: number, end: number) =>
  act(() => mockPlayerProps!.onSelectionChange!({ start, end }, 'user'));

const continueDialog = (changes: Partial<DialogResult>) =>
  act(async () => {
    await mockDialogProps!.onContinue({
      title: 'Verse',
      note: '',
      name: SPEAKER,
      selection: mockDialogProps!.selection,
      replacementDuration: 1,
      audio: clip('verse'),
      ...changes,
    });
  });

const iconButton = (icon: string, title?: string) =>
  (title ? within(screen.getByText(title).parentElement!) : screen)
    .getByTestId(icon)
    .closest('button')!;

const button = (name: string) => screen.getByRole('button', { name });

const dialogButton = async (name: string) =>
  within(await screen.findByRole('dialog')).getByRole('button', { name });

const dialogClosed = () =>
  waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

/** Opens the page on rendered audio, then switches to its replacements. */
const openReplacements = async (user: ReturnType<typeof userEvent.setup>) => {
  await renderPage();
  await user.click(screen.getByLabelText('seeRendered'));
};

const addVerse = async (user: ReturnType<typeof userEvent.setup>) => {
  selectRange(6, 7);
  await user.click(button('addReplacement'));
  await continueDialog({});
};

const deleteRow = async (
  user: ReturnType<typeof userEvent.setup>,
  title: string
) => {
  await user.click(iconButton('DeleteOutlineIcon', title));
  await waitFor(() =>
    expect(screen.queryByText(title)).not.toBeInTheDocument()
  );
};

beforeEach(() => {
  mockPassageAudio = { id: 'mf1', attributes: { note: '' } };
  mockRenderingUrl = undefined;
  mockRendering = undefined;
  mockFiles = new Map([['mf1', PASSAGE_AUDIO]]);
  mockUnversioned = [];
  mockVersioned = [];
  mockPlayerProps = null;
  mockDialogProps = null;
  mockStoredTask = undefined;
  mockGlobals = { connected: true };
  mockSaveInfillingTask.mockImplementation(
    async (_mediaId: string, task: AiTask | undefined) => {
      mockStoredTask = task;
    }
  );
  mockUploadRecordings.mockResolvedValue(new Map());
  mockSaveUnversioned.mockImplementation(async (r: Replacement[]) => r);
  // Going back makes the browser send popstate a moment later, which the page handles.
  mockNavigate.mockReset().mockImplementation((to: unknown) => {
    if (to === -1)
      setTimeout(() => window.dispatchEvent(new PopStateEvent('popstate')));
  });
  let saved = 0;
  mockSaveReplacement.mockReset().mockImplementation(async () => `s${++saved}`);
  mockAttachRendering.mockResolvedValue('mf2');
  mockDeleteReplacement.mockResolvedValue(undefined);
  mockRequestAudioAi.mockImplementation(
    async ({ cb, onStarted }: IRequestAudio) => {
      await onStarted?.('task1');
      cb(RENDERED_FILE);
    }
  );
});

describe('ReplaceAudio loading', () => {
  it('asks for a selection when there are no replacements', async () => {
    await renderPage();

    expect(screen.getByText('dragToMark')).toBeInTheDocument();
    expect(button('renderReplacements')).toBeDisabled();
  });

  it('lists the working replacements at their times in the edited audio', async () => {
    mockUnversioned = [INTRO, VERSE];

    await renderPage();

    expect(screen.getByText('0:01 - 0:03')).toBeInTheDocument();
    expect(screen.getByText('0:06 - 0:08')).toBeInTheDocument();
    expect(button('renderReplacements')).toBeEnabled();
    expect(mockSaveReplacement).not.toHaveBeenCalled();
  });

  it("loads an AI-rendered version's own replacements and clears the unversioned ones", async () => {
    const user = userEvent.setup();
    withAiVersion();
    mockVersioned = [INTRO];
    mockUnversioned = [VERSE];

    await openReplacements(user);

    expect(screen.getByText('Intro')).toBeInTheDocument();
    expect(screen.queryByText('Verse')).not.toBeInTheDocument();
    expect(mockClearUnversioned).toHaveBeenCalledWith(PASSAGE_ID);
  });

  it("keeps the unversioned replacements when their rendering's audio can't be loaded", async () => {
    withAiVersion();
    mockRenderingUrl = 'https://s3/rendering.wav';
    mockUnversioned = [INTRO];

    await renderPage();

    expect(screen.getByText('Intro')).toBeInTheDocument();
    expect(mockClearUnversioned).not.toHaveBeenCalled();
  });
});

describe('ReplaceAudio reviewing a rendering', () => {
  it('shows an AI-made active version for review, with its note', async () => {
    withAiVersion();
    mockPassageAudio.attributes.note = 'First take';
    mockVersioned = [INTRO];

    await renderPage();

    expect(mockPlayerProps?.audioSource).toBe(AI_VERSION_AUDIO);
    expect(screen.queryByText('Intro')).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText('notePlaceholder')).toHaveValue(
      'First take'
    );
    expect(button('useThisVersion')).toBeDisabled();
  });

  it('uses an unversioned rendering as the new version, with the note typed for it', async () => {
    const user = userEvent.setup();
    withUnversionedRendering();
    mockUnversioned = [INTRO];
    await renderPage();

    await user.type(screen.getByPlaceholderText('notePlaceholder'), 'New');
    await user.click(button('useThisVersion'));

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith(-1));
    expect(mockAttachRendering).toHaveBeenCalledWith('mf1', 'New', SPEAKER);
    expect(mockAssociate).toHaveBeenCalledWith(PASSAGE_ID, 'mf2');
  });

  it('makes the new version from the original recording when the active version is AI-made', async () => {
    const user = userEvent.setup();
    withAiVersion();
    withUnversionedRendering();
    mockUnversioned = [INTRO];
    await renderPage();

    await user.click(button('useThisVersion'));

    await waitFor(() =>
      expect(mockAttachRendering).toHaveBeenCalledWith('mf0', '', SPEAKER)
    );
  });

  it('switches between the rendering and the replacements', async () => {
    const user = userEvent.setup();
    withUnversionedRendering();
    mockUnversioned = [INTRO];
    await renderPage();
    expect(mockPlayerProps?.audioSource).toBe(UNVERSIONED_RENDERING);

    await user.click(screen.getByLabelText('seeRendered'));

    expect(screen.getByText('Intro')).toBeInTheDocument();
    expect(mockPlayerProps?.audioSource).toBe(mockComposedAudio);
    expect(button('renderReplacements')).toBeDisabled();

    await user.click(screen.getByLabelText('seeRendered'));

    expect(mockPlayerProps?.audioSource).toBe(UNVERSIONED_RENDERING);
  });
});

describe('ReplaceAudio imported selection', () => {
  it('selects an imported range at its place in the edited audio', async () => {
    mockUnversioned = [INTRO];

    await renderPage({ start: 4, end: 5 });

    await waitFor(() =>
      expect(mockPlayer.updateSelection).toHaveBeenCalledWith({
        start: 5,
        end: 6,
      })
    );
  });

  it('warns about and drops an imported range that overlaps a replacement', async () => {
    mockUnversioned = [INTRO];

    await renderPage({ start: 1.5, end: 3 });

    await waitFor(() =>
      expect(mockShowMessage).toHaveBeenCalledWith('selectionOverlaps')
    );
    expect(mockPlayer.updateSelection).not.toHaveBeenCalled();
  });

  it('opens on the replacements rather than the rendering', async () => {
    withUnversionedRendering();
    mockUnversioned = [INTRO];

    await renderPage({ start: 4, end: 5 });

    expect(screen.getByText('Intro')).toBeInTheDocument();
  });
});

describe('ReplaceAudio adding a replacement', () => {
  it('offers to add a replacement at the selected range', async () => {
    const user = userEvent.setup();
    await renderPage();

    selectRange(1, 2.5);
    expect(screen.getByText('tapToAdd')).toBeInTheDocument();
    expect(screen.getByText('0:01 - 0:02')).toBeInTheDocument();
    await user.click(button('addReplacement'));

    expect(mockDialogProps).toMatchObject({
      selection: { start: 1, end: 2.5 },
      speaker: SPEAKER,
      originalComposedAudio: PASSAGE_AUDIO,
    });
  });

  it('saves a new replacement at its time in the original recording', async () => {
    const user = userEvent.setup();
    mockUnversioned = [INTRO];
    await renderPage();
    selectRange(6, 7);
    await user.click(button('addReplacement'));

    await continueDialog({});

    expect(mockSaveReplacement).toHaveBeenCalledWith(
      expect.objectContaining({ selection: { start: 5, end: 6 } })
    );
    expect(screen.queryByTestId('replacement-dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Verse')).toBeInTheDocument();
    expect(mockPlayer.updateSelection).toHaveBeenLastCalledWith(null);
  });

  it('keeps the dialog open when the replacement cannot be saved', async () => {
    const user = userEvent.setup();
    mockSaveReplacement.mockResolvedValueOnce(undefined);
    await renderPage();
    selectRange(1, 2);
    await user.click(button('addReplacement'));

    await continueDialog({});

    expect(screen.getByTestId('replacement-dialog')).toBeInTheDocument();
    expect(screen.queryByText('Verse')).not.toBeInTheDocument();
  });
});

describe('ReplaceAudio editing and deleting', () => {
  it('edits a replacement, and Undo puts it back', async () => {
    const user = userEvent.setup();
    mockUnversioned = [INTRO];
    await renderPage();
    await user.click(iconButton('EditIcon', 'Intro'));
    await waitFor(() => expect(mockDialogProps?.editData).toBe(INTRO));

    await continueDialog({ title: 'Opening', audio: INTRO.audio });

    expect(mockUpdateReplacement).toHaveBeenCalledWith(
      'r1',
      expect.objectContaining({ title: 'Opening', audio: undefined })
    );
    expect(screen.getByText('Opening')).toBeInTheDocument();

    await user.click(iconButton('UndoIcon'));

    await waitFor(() => expect(screen.getByText('Intro')).toBeInTheDocument());
    expect(mockUpdateReplacement).toHaveBeenLastCalledWith(
      'r1',
      expect.objectContaining({ title: 'Intro', audio: undefined })
    );
  });

  it('sends a new recording from an edit, and the old one on Undo', async () => {
    const user = userEvent.setup();
    const retake = clip('retake');
    mockUnversioned = [INTRO];
    await renderPage();
    await user.click(iconButton('EditIcon', 'Intro'));
    await waitFor(() => expect(mockDialogProps).not.toBeNull());

    await continueDialog({ title: 'Intro', audio: retake });
    await user.click(iconButton('UndoIcon'));

    await waitFor(() =>
      expect(mockUpdateReplacement).toHaveBeenLastCalledWith(
        'r1',
        expect.objectContaining({ audio: INTRO.audio })
      )
    );
    expect(mockUpdateReplacement).toHaveBeenCalledWith(
      'r1',
      expect.objectContaining({ audio: retake })
    );
  });

  it('edits a replacement at its time in the audio without that replacement', async () => {
    const user = userEvent.setup();
    mockUnversioned = [INTRO, VERSE];
    await renderPage();

    await user.click(iconButton('EditIcon', 'Verse'));
    await waitFor(() =>
      expect(mockDialogProps?.selection).toEqual({ start: 6, end: 7 })
    );
    await continueDialog({ selection: { start: 6.5, end: 7.5 } });

    expect(mockUpdateReplacement).toHaveBeenCalledWith(
      'r2',
      expect.objectContaining({ selectionStart: 5.5, selectionEnd: 6.5 })
    );
  });

  it('deletes a replacement, and Undo brings it back', async () => {
    const user = userEvent.setup();
    mockUnversioned = [INTRO];
    await renderPage();

    await deleteRow(user, 'Intro');
    expect(mockDeleteReplacement).toHaveBeenCalledWith('r1');

    await user.click(iconButton('UndoIcon'));

    await waitFor(() => expect(screen.getByText('Intro')).toBeInTheDocument());
    expect(mockSaveReplacement).toHaveBeenCalledWith(INTRO);
    expect(screen.queryByRole('button', { name: 'reset' })).toBeNull();
  });

  it('shows saving and disables changes until a delete finishes', async () => {
    const user = userEvent.setup();
    let finishDelete = () => {};
    mockDeleteReplacement.mockReturnValueOnce(
      new Promise<void>((resolve) => (finishDelete = resolve))
    );
    mockUnversioned = [INTRO, VERSE];
    await renderPage();

    await user.click(iconButton('DeleteOutlineIcon', 'Intro'));

    expect(screen.getByText('saving')).toBeInTheDocument();
    expect(iconButton('EditIcon', 'Verse')).toBeDisabled();

    await act(async () => finishDelete());

    expect(screen.getByText('saved')).toBeInTheDocument();
    expect(iconButton('EditIcon', 'Verse')).toBeEnabled();
  });
});

describe('ReplaceAudio changes made after a rendering', () => {
  beforeEach(() => {
    withUnversionedRendering();
    mockUnversioned = [INTRO];
  });

  it('keeps them on the page, marked Unsaved, and Undo restores a deleted one', async () => {
    const user = userEvent.setup();
    await openReplacements(user);
    expect(screen.getByText('saved')).toBeInTheDocument();

    await addVerse(user);
    await deleteRow(user, 'Intro');

    expect(screen.getByText('Verse')).toBeInTheDocument();
    expect(screen.getByText('unsaved')).toBeInTheDocument();

    await user.click(iconButton('UndoIcon'));

    expect(await screen.findByText('Intro')).toBeInTheDocument();
    expect(mockSaveReplacement).not.toHaveBeenCalled();
    expect(mockDeleteReplacement).not.toHaveBeenCalled();
  });

  it('saves them once the server accepts the render job', async () => {
    const user = userEvent.setup();
    const uploads = new Map([['verse', 'media1']]);
    mockUploadRecordings.mockResolvedValue(uploads);
    let request: IRequestAudio | undefined;
    mockRequestAudioAi.mockImplementationOnce(async (r: IRequestAudio) => {
      request = r;
    });
    await openReplacements(user);
    await addVerse(user);

    await user.click(button('renderReplacements'));
    await user.click(await dialogButton('confirm'));
    await waitFor(() => expect(request).toBeDefined());

    const verse = expect.objectContaining({ title: 'Verse' });
    expect(mockUploadRecordings).toHaveBeenCalledWith([verse]);
    expect(mockSaveUnversioned).not.toHaveBeenCalled();

    await act(async () => request!.onStarted!('task1'));

    expect(mockSaveUnversioned).toHaveBeenCalledWith([INTRO, verse], uploads);
    expect(screen.getByText('saved')).toBeInTheDocument();
  });

  it('starts no job and saves nothing when a recording fails to upload', async () => {
    const user = userEvent.setup();
    mockUploadRecordings.mockRejectedValue(new Error('upload failed'));
    await openReplacements(user);
    await addVerse(user);

    await user.click(button('renderReplacements'));
    await user.click(await dialogButton('confirm'));

    await waitFor(() =>
      expect(mockShowMessage).toHaveBeenCalledWith('renderFailed', 'error')
    );
    expect(mockRequestAudioAi).not.toHaveBeenCalled();
    expect(mockSaveUnversioned).not.toHaveBeenCalled();
    expect(screen.getByText('Verse')).toBeInTheDocument();
    expect(screen.getByText('unsaved')).toBeInTheDocument();
  });
});

describe('ReplaceAudio rendering', () => {
  it('renders the replacements with AI and shows the result for review', async () => {
    const user = userEvent.setup();
    mockUnversioned = [INTRO];
    await renderPage();

    await user.click(button('renderReplacements'));

    await waitFor(() =>
      expect(mockSaveRendering).toHaveBeenCalledWith(RENDERED_FILE)
    );
    const [request] = mockRequestAudioAi.mock.calls[0];
    expect(request.func).toBe('infilling');
    expect(request.payload.fileUrl).toBe(request.file.name);
    expect(request.file.type).toBe('audio/wav');
    expect(JSON.parse(request.payload.replacements)).toEqual([
      { start: 1, end: 2, audio_format: 'wav', audio_base64: 'QUJD' },
    ]);
    expect(mockPlayerProps?.audioSource).toBe(RENDERED_FILE);
    expect(button('useThisVersion')).toBeEnabled();
  });

  it('asks before replacing an unversioned rendering', async () => {
    const user = userEvent.setup();
    withUnversionedRendering();
    mockUnversioned = [INTRO, VERSE];
    await renderPage();
    await user.click(screen.getByLabelText('seeRendered'));
    await deleteRow(user, 'Verse');

    await user.click(button('renderReplacements'));
    expect(await screen.findByText('renderOverwrite')).toBeInTheDocument();
    await user.click(await dialogButton('cancel'));
    await dialogClosed();
    expect(mockRequestAudioAi).not.toHaveBeenCalled();

    await user.click(button('renderReplacements'));
    await user.click(await dialogButton('confirm'));

    await waitFor(() => expect(mockSaveRendering).toHaveBeenCalled());
  });

  it('saves the job when the server accepts it, and clears it when the rendering arrives', async () => {
    const user = userEvent.setup();
    mockUnversioned = [INTRO];
    await renderPage();

    await user.click(button('renderReplacements'));

    await waitFor(() =>
      expect(mockSaveInfillingTask).toHaveBeenLastCalledWith('mf1', undefined)
    );
    expect(mockSaveInfillingTask).toHaveBeenCalledWith('mf1', {
      taskId: 'task1',
      startedAt: expect.any(Number),
    });
  });

  it('goes back to the AI-rendered version when the job fails, keeping the changes on screen', async () => {
    const user = userEvent.setup();
    mockRequestAudioAi.mockImplementationOnce(
      async ({ cb, onStarted }: IRequestAudio) => {
        await onStarted?.('task1');
        cb(new Error('job failed'));
      }
    );
    withAiVersion();
    mockVersioned = [INTRO, VERSE];
    await openReplacements(user);
    await deleteRow(user, 'Verse');

    await user.click(button('renderReplacements'));

    await waitFor(() =>
      expect(mockSaveInfillingTask).toHaveBeenLastCalledWith('mf1', undefined)
    );
    expect(mockShowMessage).toHaveBeenCalledWith('renderFailed', 'error');
    expect(screen.queryByText('Verse')).not.toBeInTheDocument();
    expect(screen.getByText('unsaved')).toBeInTheDocument();

    await user.click(button('reset'));
    await user.click(await dialogButton('reset'));
    await dialogClosed();

    expect(screen.getByText('Verse')).toBeInTheDocument();
    await user.click(screen.getByLabelText('seeRendered'));
    expect(mockPlayerProps?.audioSource).toBe(AI_VERSION_AUDIO);
  });

  it('asks to be online before rendering', async () => {
    const user = userEvent.setup();
    mockGlobals.connected = false;
    mockUnversioned = [INTRO];
    await renderPage();

    await user.click(button('renderReplacements'));

    expect(mockShowMessage).toHaveBeenCalledWith('mustBeOnline');
    expect(mockRequestAudioAi).not.toHaveBeenCalled();
  });

  it('stops waiting when the page closes during a rendering, and keeps the job', async () => {
    const user = userEvent.setup();
    let request: IRequestAudio | undefined;
    mockRequestAudioAi.mockImplementationOnce(async (r: IRequestAudio) => {
      request = r;
      r.onStarted?.('task1');
    });
    mockUnversioned = [INTRO];
    const view = await renderPage();
    await user.click(button('renderReplacements'));
    await waitFor(() => expect(request).toBeDefined());
    expect(mockGlobals.busyMessage).toBe('renderWait');

    view.unmount();

    expect(request!.cancelRef.current).toBe(true);
    expect(mockGlobals.importexportBusy).toBe(false);
    // useAudioAi reports the stop on its next check.
    await act(async () =>
      request!.cb(new AudioAiError(AudioAiErrorCode.canceled))
    );
    expect(mockSaveInfillingTask).not.toHaveBeenCalledWith('mf1', undefined);
  });
});

describe('ReplaceAudio rendering started before the page opened', () => {
  const resumed = () => mockResumeAudioAi.mock.calls[0][0] as IResumeAudio;

  beforeEach(() => {
    mockStoredTask = { taskId: 'task1', startedAt: 5 };
    mockUnversioned = [INTRO];
  });

  it('waits for that job again, then shows the rendering and clears the job', async () => {
    await renderPage();

    await waitFor(() => expect(mockGlobals.busyMessage).toBe('renderWait'));
    expect(mockGlobals.importexportBusy).toBe(true);
    expect(resumed()).toMatchObject({
      func: 'infilling',
      taskId: 'task1',
      startedAt: 5,
    });

    await act(async () => resumed().cb(RENDERED_FILE));

    await waitFor(() =>
      expect(mockPlayerProps?.audioSource).toBe(RENDERED_FILE)
    );
    expect(mockSaveRendering).toHaveBeenCalledWith(RENDERED_FILE);
    expect(mockSaveInfillingTask).toHaveBeenCalledWith('mf1', undefined);
    expect(mockGlobals.importexportBusy).toBe(false);
    expect(mockGlobals.busyMessage).toBe('');
    expect(button('useThisVersion')).toBeEnabled();
  });

  it('clears a job that failed and shows the replacements again', async () => {
    await renderPage();
    await waitFor(() => expect(mockGlobals.busyMessage).toBe('renderWait'));

    await act(async () => resumed().cb(new Error('AI result timed out')));

    await waitFor(() => expect(mockGlobals.importexportBusy).toBe(false));
    expect(mockSaveInfillingTask).toHaveBeenCalledWith('mf1', undefined);
    expect(mockSaveRendering).not.toHaveBeenCalled();
    expect(screen.getByText('Intro')).toBeInTheDocument();
  });
});

describe('ReplaceAudio reset', () => {
  it('resets changed replacements to the ones the page loaded with', async () => {
    const user = userEvent.setup();
    mockUnversioned = [INTRO];
    await renderPage();
    await deleteRow(user, 'Intro');

    await user.click(button('reset'));
    expect(await screen.findByText('resetToLoaded')).toBeInTheDocument();
    await user.click(await dialogButton('reset'));

    await waitFor(() => expect(screen.getByText('Intro')).toBeInTheDocument());
    expect(mockDeleteUnversioned).toHaveBeenCalledWith(PASSAGE_ID);
    expect(mockSaveReplacement).toHaveBeenCalledWith(INTRO);
  });

  it("goes back to the rendering's replacements, after a warning, without saving anything", async () => {
    const user = userEvent.setup();
    withUnversionedRendering();
    mockUnversioned = [INTRO, VERSE];
    await openReplacements(user);
    await deleteRow(user, 'Verse');

    await user.click(button('reset'));
    expect(await screen.findByText('resetToRendering')).toBeInTheDocument();
    await user.click(await dialogButton('cancel'));
    await dialogClosed();
    expect(screen.queryByText('Verse')).not.toBeInTheDocument();

    await user.click(button('reset'));
    await user.click(await dialogButton('reset'));
    await dialogClosed();

    expect(screen.getByText('Verse')).toBeInTheDocument();
    expect(screen.getByLabelText('seeRendered')).toBeInTheDocument();
    expect(mockDeleteUnversioned).not.toHaveBeenCalled();
    expect(mockSaveReplacement).not.toHaveBeenCalled();
  });
});

describe('ReplaceAudio exit', () => {
  const changeAfterRendering = async (
    user: ReturnType<typeof userEvent.setup>
  ) => {
    withUnversionedRendering();
    mockUnversioned = [INTRO, VERSE];
    await openReplacements(user);
    await deleteRow(user, 'Verse');
  };

  it('leaves straight away when there is no rendering', async () => {
    const user = userEvent.setup();
    mockUnversioned = [INTRO];
    await renderPage();
    await deleteRow(user, 'Intro');

    await user.click(button('exit'));

    await waitFor(() => expect(mockOnExit).toHaveBeenCalled());
    expect(mockDeleteUnversioned).not.toHaveBeenCalled();
  });

  it('warns before leaving changes made after a rendering, and drops them on Confirm', async () => {
    const user = userEvent.setup();
    await changeAfterRendering(user);

    await user.click(button('exit'));
    expect(await screen.findByText('exitWarning')).toBeInTheDocument();
    await user.click(await dialogButton('cancel'));
    await dialogClosed();
    expect(mockOnExit).not.toHaveBeenCalled();
    expect(mockOnExitCanceled).toHaveBeenCalled();

    await user.click(button('exit'));
    await user.click(await dialogButton('confirm'));

    await waitFor(() => expect(mockOnExit).toHaveBeenCalled());
    expect(mockSaveUnversioned).not.toHaveBeenCalled();
  });

  it('warns when the browser Back button would leave changes made since the rendering', async () => {
    const user = userEvent.setup();
    await changeAfterRendering(user);

    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    expect(await screen.findByText('exitWarning')).toBeInTheDocument();
  });

  it('asks the browser to confirm closing the tab only with changes made since the rendering', async () => {
    const user = userEvent.setup();
    const closeTab = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    withUnversionedRendering();
    mockUnversioned = [INTRO, VERSE];
    await renderPage();
    expect(closeTab()).toBe(false);

    await user.click(screen.getByLabelText('seeRendered'));
    await deleteRow(user, 'Verse');

    expect(closeTab()).toBe(true);
  });
});

describe('ReplaceAudio discard and exit', () => {
  const openDiscard = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(iconButton('MoreVertIcon'));
    await user.click(
      await screen.findByRole('menuitem', { name: 'discardAndExit' })
    );
    await screen.findByText('discardWarning');
  };

  const keepRecordings = () =>
    within(screen.getByRole('dialog')).getByRole('checkbox', {
      name: 'keepRecordings',
    });

  it('can discard the rendering and working replacements, keeping the originals', async () => {
    const user = userEvent.setup();
    await renderPage();

    await openDiscard(user);
    await user.click(await dialogButton('confirm'));

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith(-1));
    expect(mockDeleteUnversioned).toHaveBeenCalledWith(PASSAGE_ID, true);
    expect(mockDiscardRendering).toHaveBeenCalledWith(PASSAGE_ID);
  });

  it('removes the originals too when Keep is unchecked', async () => {
    const user = userEvent.setup();
    await renderPage();

    await openDiscard(user);
    await user.click(keepRecordings());
    await user.click(await dialogButton('confirm'));

    await waitFor(() =>
      expect(mockDeleteUnversioned).toHaveBeenCalledWith(PASSAGE_ID, false)
    );
  });

  it('keeps recordings made since the rendering when Keep is checked', async () => {
    const user = userEvent.setup();
    withUnversionedRendering();
    mockUnversioned = [INTRO];
    await openReplacements(user);
    await addVerse(user);

    await openDiscard(user);
    await user.click(await dialogButton('confirm'));

    await waitFor(() => expect(mockOnExit).toHaveBeenCalled());
    expect(mockUploadRecordings).toHaveBeenCalledWith([
      expect.objectContaining({ title: 'Verse' }),
    ]);
    expect(mockSaveUnversioned).toHaveBeenCalled();
    expect(mockDeleteUnversioned).toHaveBeenCalledWith(PASSAGE_ID, true);
  });

  it('stays on the page and discards nothing when a recording fails to upload', async () => {
    const user = userEvent.setup();
    mockUploadRecordings.mockRejectedValue(new Error('upload failed'));
    withUnversionedRendering();
    mockUnversioned = [INTRO];
    await openReplacements(user);
    await addVerse(user);

    await openDiscard(user);
    await user.click(await dialogButton('confirm'));

    await waitFor(() =>
      expect(mockShowMessage).toHaveBeenCalledWith('uploadFailed', 'error')
    );
    expect(mockDiscardRendering).not.toHaveBeenCalled();
    expect(mockDeleteUnversioned).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('leaves everything on Cancel', async () => {
    const user = userEvent.setup();
    await renderPage();

    await openDiscard(user);
    await user.click(keepRecordings());
    await user.click(await dialogButton('cancel'));
    await dialogClosed();

    expect(mockDeleteUnversioned).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
