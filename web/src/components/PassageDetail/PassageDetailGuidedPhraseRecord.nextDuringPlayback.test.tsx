import { act, cleanup, waitFor } from '@testing-library/react';
import {
  harness,
  mountAndSettle,
  resetHarness,
  stubControls,
} from './guidedPhraseRecordSpecHarness';

/**
 * TT-7690 - Record button stays inactive after clicking Next during playback.
 *
 * Repro of the reported flow (PBT / Careful Speech):
 *   1) three segments; record segment 1, auto-save
 *   2) Play segment 1
 *   3) *while it is still playing* click Next -> segment 2 is selected and plays
 *   4) let segment 2 finish
 *   -> the Record button never re-enables.
 *
 * Root cause lived in `playCurrentClause`: after seeking to the new clause it
 * only (re)started playback when `!ctrl.isPlaying()`. When Next is pressed while
 * audio is still playing, `ctrl.isPlaying()` is true, so `!ctrl.isPlaying()` is
 * false, the guarded block is skipped, `setPlay(true)` is never called, and the
 * region for the new clause is never armed (`gotoTime` -> `wsGoto` clears
 * `playRegionRef` via `resetPlayingRegion`). With no armed region, the
 * `region-out` handler never fires `onRegionPlayEnd` when the new segment ends,
 * so `handleRegionPlayEnd` never runs, `phase` never becomes 'recordReady' and
 * `currentClausePlayed` stays false -> `allowRecord` stays false -> Record is
 * disabled.
 *
 * The observable seam here is whether Next (re)starts region playback for the
 * new clause. Restarting playback (setPlay(true)) is the only lever the
 * component pulls to arm `playRegionRef`, so a correct fix must call it even
 * when playback is already running. The "playing" case below currently fails;
 * the "paused" case is the passing baseline that shows the contrast.
 */

const mountAndPlay = async () => {
  const utils = await mountAndSettle();
  await waitFor(() => expect(stubControls.gotoTime).toHaveBeenCalled());
  return utils;
};

/** Enter the recording pass so Next navigates between clauses (plays each). */
const startRecordingPass = async () => {
  await act(async () => {
    (harness.controlsProps?.onStartRecording as () => void)();
  });
  await waitFor(() =>
    expect(harness.controlsProps?.recordingPassStarted).toBe(true)
  );
};

beforeEach(resetHarness);
afterEach(() => cleanup());

describe('PassageDetailGuidedPhraseRecord - Next during playback (TT-7690)', () => {
  it('baseline: Next while paused starts playback of the next clause', async () => {
    await mountAndPlay();
    await startRecordingPass();

    // Not playing when Next is pressed.
    stubControls.isPlaying.mockReturnValue(false);
    stubControls.setPlay.mockClear();

    await act(async () => {
      (harness.controlsProps?.onNextClause as () => void)();
    });

    // Region playback for the new clause is (re)started -> region-out will fire
    // onRegionPlayEnd -> Record re-enables when it ends.
    await waitFor(() =>
      expect(stubControls.setPlay).toHaveBeenCalledWith(true)
    );
  });

  it('Next *during playback* still (re)starts playback of the next clause', async () => {
    await mountAndPlay();
    await startRecordingPass();

    // Segment is currently playing when the user clicks Next.
    stubControls.isPlaying.mockReturnValue(true);
    stubControls.setPlay.mockClear();

    await act(async () => {
      (harness.controlsProps?.onNextClause as () => void)();
    });

    // BUG (TT-7690): playCurrentClause skips setPlay(true) because isPlaying()
    // is true, so the new clause's region is never armed and the region-end
    // chain that re-enables Record never fires. A correct fix must (re)start
    // playback for the new clause here.
    await waitFor(() =>
      expect(stubControls.setPlay).toHaveBeenCalledWith(true)
    );
  });
});
