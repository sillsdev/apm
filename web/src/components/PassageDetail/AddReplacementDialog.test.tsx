/// <reference types="jest" />
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AudioPlayerProps } from '../AudioPlayer';
import type { MediaFileD } from '../../model';

const SPEAKER = 'Ana';
const SELECTION = { start: 2, end: 4 };

const clip = (name: string) => new Blob([name], { type: 'audio/wav' });
const PASSAGE_AUDIO = clip('passage');
const SPLICED = clip('spliced');
const RETAKE = clip('retake');
const EDITED = clip('edited');
const HISTORY_AUDIO = clip('history');
const mockDurations = new Map([
  [RETAKE, 3],
  [EDITED, 2.5],
  [HISTORY_AUDIO, 1.5],
]);

const mockStrings = new Proxy({}, { get: (_target, key) => String(key) });
const mockOnCancel = jest.fn();
const mockOnContinue = jest.fn();
const mockPushUndo = jest.fn();
const mockFetchUrl = jest.fn();
const mockReplaceAudioSegment = jest.fn();

let mockPlayers: Record<string, AudioPlayerProps>;
let mockRecording: boolean;

jest.mock('../AudioPlayer', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const MockAudioPlayer = ReactActual.forwardRef(
    (props: AudioPlayerProps, ref) => {
      mockPlayers[props.label!] = props;
      ReactActual.useImperativeHandle(ref, () => ({ pushUndo: mockPushUndo }));
      return null;
    }
  );
  MockAudioPlayer.displayName = 'MockAudioPlayer';
  return { AudioPlayer: MockAudioPlayer };
});

jest.mock('../Sheet/PassagePlayButton', () => ({
  PassagePlayButton: () => null,
}));

jest.mock('react-redux', () => ({
  useSelector: (selector: (state: unknown) => unknown) => selector({}),
  shallowEqual: jest.fn(),
}));

jest.mock('../../selector', () => ({
  audioReplaceSelector: () => mockStrings,
  mainSelector: () => mockStrings,
  sharedSelector: () => mockStrings,
}));

jest.mock('../../context/usePassageDetailContext', () => () => ({
  recording: mockRecording,
}));

jest.mock('../../context/useGlobal', () => {
  const memory = { keyMap: {} };
  return { useGlobal: () => [memory] };
});

jest.mock('../../crud', () => ({
  remoteId: (_table: string, id: string) => `server-${id}`,
  useFetchUrlNow: () => mockFetchUrl,
}));

jest.mock('../../utils', () => ({
  loadBlobAsync: async (url: string) =>
    url === 'url-server-m1' ? HISTORY_AUDIO : undefined,
}));

jest.mock('../../utils/audioUtils', () => ({
  ...jest.requireActual('../../utils/audioUtils'),
  replaceAudioSegment: (...args: unknown[]) => mockReplaceAudioSegment(...args),
}));

import AddReplacementDialog from './AddReplacementDialog';

const INTRO = {
  id: 'm1',
  attributes: { topic: 'Intro', note: 'Slower', performedBy: 'Ben' },
} as unknown as MediaFileD;

const renderDialog = (
  props: Partial<Parameters<typeof AddReplacementDialog>[0]> = {}
) =>
  render(
    <AddReplacementDialog
      open
      originalComposedAudio={PASSAGE_AUDIO}
      selection={SELECTION}
      speaker={SPEAKER}
      onCancel={mockOnCancel}
      onContinue={mockOnContinue}
      {...props}
    />
  );

const preview = () => mockPlayers['replacement passage'];
const button = (name: string) => screen.getByRole('button', { name });
const field = (name: string) => screen.getByRole('textbox', { name });

const setReplacement = async (
  user: ReturnType<typeof userEvent.setup>,
  audio: Blob
) => {
  act(() => mockPlayers['replacement'].onAudioChange!(audio));
  await user.click(button('setAsReplacement'));
  await waitFor(() => expect(preview().audioSource).toBe(SPLICED));
};

beforeEach(() => {
  mockPlayers = {};
  mockRecording = false;
  mockFetchUrl.mockImplementation(
    async ({ id }: { id: string }) => `url-${id}`
  );
  mockReplaceAudioSegment.mockImplementation(
    async (_source: Blob, _start: number, _end: number, replacement: Blob) => ({
      blob: SPLICED,
      replacementDuration: mockDurations.get(replacement),
    })
  );
});

describe('AddReplacementDialog', () => {
  it('starts a new replacement with the speaker as name', () => {
    renderDialog();

    expect(screen.getByText('addReplacement')).toBeInTheDocument();
    expect(field('title')).toHaveValue('');
    expect(field('name')).toHaveValue(SPEAKER);
    expect(preview().audioSource).toBe(PASSAGE_AUDIO);
    expect(preview().stickySelection).toEqual(SELECTION);
    expect(button('setAsReplacement')).toBeDisabled();
    expect(button('continue')).toBeDisabled();
  });

  it('splices the recording into the passage and continues with it', async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.type(field('title'), ' Intro ');

    await setReplacement(user, RETAKE);
    await user.click(button('continue'));

    expect(mockReplaceAudioSegment).toHaveBeenCalledWith(
      PASSAGE_AUDIO,
      2,
      4,
      RETAKE
    );
    expect(preview().stickySelection).toEqual({ start: 2, end: 5 });
    expect(mockOnContinue).toHaveBeenCalledWith({
      title: 'Intro',
      note: '',
      name: SPEAKER,
      selection: SELECTION,
      replacementDuration: 3,
      audio: RETAKE,
    });
  });

  it('marks the title and does not continue without one', async () => {
    const user = userEvent.setup();
    renderDialog();
    await setReplacement(user, RETAKE);

    await user.click(button('continue'));

    expect(mockOnContinue).not.toHaveBeenCalled();
    expect(field('title')).toHaveAttribute('aria-invalid', 'true');
  });

  it('previews an edited replacement and continues with it unchanged', async () => {
    const user = userEvent.setup();
    renderDialog({
      editData: { id: 'r1', title: 'Intro', note: 'Slower', audio: EDITED },
    });
    await waitFor(() => expect(preview().audioSource).toBe(SPLICED));

    await user.click(button('continue'));

    expect(screen.getByText('editReplacement')).toBeInTheDocument();
    expect(preview().stickySelection).toEqual({ start: 2, end: 4.5 });
    expect(mockOnContinue).toHaveBeenCalledWith({
      title: 'Intro',
      note: 'Slower',
      name: SPEAKER,
      selection: SELECTION,
      replacementDuration: 2.5,
      audio: EDITED,
    });
  });

  it('re-splices where the user drags the replacement, in passage time', async () => {
    const user = userEvent.setup();
    renderDialog();
    await setReplacement(user, RETAKE);

    // The 3s replacement moves from 2-5 to 6-9 in the preview, which is
    // 5-8 in the passage once its extra second is taken out.
    await act(() => preview().onSelectionChange!({ start: 6, end: 9 }, 'user'));

    expect(mockReplaceAudioSegment).toHaveBeenLastCalledWith(
      PASSAGE_AUDIO,
      5,
      8,
      RETAKE
    );
    expect(preview().stickySelection).toEqual({ start: 5, end: 8 });
  });

  it('shifts later highlights by the change in length', async () => {
    const user = userEvent.setup();
    const before = { start: 0, end: 1, color: 'orange' };
    renderDialog({
      existingHighlights: [before, { start: 6, end: 7, color: 'orange' }],
    });

    await setReplacement(user, RETAKE);

    expect(preview().highlights).toEqual([
      before,
      { start: 7, end: 8, color: 'orange' },
      { start: 2, end: 5, color: expect.any(String) },
    ]);
  });

  it('goes back to no replacement on Undo', async () => {
    const user = userEvent.setup();
    renderDialog();
    await setReplacement(user, RETAKE);
    const [undoPayload] = mockPushUndo.mock.calls[0];

    act(() => preview().onAudioChange!(PASSAGE_AUDIO, undoPayload));

    expect(button('continue')).toBeDisabled();
    expect(preview().highlights).toEqual([]);
  });

  it('loads a previous recording with its title, note and name', async () => {
    const user = userEvent.setup();
    renderDialog({ previousRecordings: [INTRO] });

    await user.click(button('previousReplacements'));
    await user.click(button('Intro — Slower'));

    await waitFor(() => expect(field('title')).toHaveValue('Intro'));
    expect(field('note')).toHaveValue('Slower');
    expect(field('name')).toHaveValue('Ben');
    expect(mockPlayers['replacement'].audioSource).toBe(HISTORY_AUDIO);
    expect(button('setAsReplacement')).toBeEnabled();
  });

  it('leaves the form alone when a previous recording fails to download', async () => {
    const user = userEvent.setup();
    mockFetchUrl.mockRejectedValueOnce(new Error('offline'));
    renderDialog({ previousRecordings: [INTRO] });

    await user.click(button('previousReplacements'));
    await user.click(button('Intro — Slower'));

    await waitFor(() => expect(mockFetchUrl).toHaveBeenCalled());
    expect(field('title')).toHaveValue('');
    expect(button('setAsReplacement')).toBeDisabled();
  });

  it('cancels from Cancel but not from Escape', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.keyboard('{Escape}');
    expect(mockOnCancel).not.toHaveBeenCalled();

    await user.click(button('cancel'));
    expect(mockOnCancel).toHaveBeenCalled();
  });

  it('turns off Cancel and Continue while recording', () => {
    mockRecording = true;
    renderDialog();

    expect(button('cancel')).toBeDisabled();
    expect(button('continue')).toBeDisabled();
  });
});
