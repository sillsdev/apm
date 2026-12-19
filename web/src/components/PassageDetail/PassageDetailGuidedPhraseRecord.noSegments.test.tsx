import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import {
  harness,
  mockShowMessage,
  mountAndSettle,
  resetHarness,
  strings,
} from './guidedPhraseRecordSpecHarness';

/**
 * TT-7733 - Fewer Segments can leave Phrase Back Translate with no segment at
 * all. Start Recording must not open the recorder then: it warns instead.
 */
const startButton = () =>
  screen.getByRole('button', { name: `${strings.startRecording} >` });

beforeEach(resetHarness);
afterEach(() => cleanup());

describe('PassageDetailGuidedPhraseRecord - no segments (TT-7733)', () => {
  it('warns and does not start recording when there is no segment', async () => {
    harness.regions = [];
    await mountAndSettle();

    await act(async () => {
      fireEvent.click(startButton());
    });

    expect(mockShowMessage).toHaveBeenCalledWith(strings.nothingToRecord);
    expect(startButton()).toBeInTheDocument();
    expect(screen.queryByLabelText(strings.speaker)).toBeNull();
  });

  it('starts recording when there is a segment', async () => {
    await mountAndSettle();

    await act(async () => {
      fireEvent.click(startButton());
    });

    expect(mockShowMessage).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('button', { name: `${strings.startRecording} >` })
    ).toBeNull();
  });
});
