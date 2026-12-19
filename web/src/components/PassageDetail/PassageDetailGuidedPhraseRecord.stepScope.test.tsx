import { act, cleanup, waitFor } from '@testing-library/react';
import {
  ctx,
  harness,
  mockResetForScope,
  mountAndSettle,
  resetHarness,
  stubControls,
  ui,
} from './guidedPhraseRecordSpecHarness';

/**
 * TT-7643 - a team can configure one Phrase Back Translation step per language,
 * and every one of them renders this same component against the same vernacular
 * audio. Where the route does not remount it between steps (the mobile route
 * did not), the instance is reused, and everything it holds for the step just
 * left - the recording pass, the clause it is parked on, and the take mounted
 * in its recorder - carried into the next language's step, so that step played
 * the other language's audio.
 *
 * The component now scopes its own reset to the step as well as the mediafile,
 * so a reused instance still opens the next step from scratch.
 */

const mountAndPlay = async () => {
  const utils = await mountAndSettle();
  await waitFor(() => expect(stubControls.gotoTime).toHaveBeenCalled());
  return utils;
};

beforeEach(resetHarness);
afterEach(() => cleanup());

describe('PassageDetailGuidedPhraseRecord - step scope (TT-7643)', () => {
  it('opens the next language step from scratch when the instance is reused', async () => {
    // Sena: every segment recorded, so the step opens in review mode with the
    // recorder mounted on Sena's take.
    harness.completed = new Set([0, 1, 2]);
    harness.recordingRow = { mediafile: { id: 'sena-take-1' } };
    const { rerender } = await mountAndPlay();
    expect(harness.controlsProps?.recordingPassStarted).toBe(true);
    expect(harness.controlsProps?.showRecorder).toBe(true);
    expect(harness.controlsProps?.recordingMediaId).toBe('sena-take-1');

    // Move to the Hebrew step without unmounting - nothing is recorded there.
    harness.completed = new Set();
    harness.recordingRow = undefined;
    ctx.currentstep = 'step-hebrew';
    await act(async () => {
      rerender(ui());
    });

    await waitFor(() =>
      expect(harness.controlsProps?.recordingPassStarted).toBe(false)
    );
    expect(harness.controlsProps?.showRecorder).toBe(false);
    expect(harness.controlsProps?.recordingMediaId).toBeUndefined();
    // The boundaries the new step opens on are the segment hook's business,
    // and this suite mocks that hook - so whether the reset it is handed
    // actually re-reads the next language's bucket is asserted against the
    // real hook in useGuidedPhraseSegments.test.tsx, not here.
    expect(mockResetForScope).toHaveBeenCalledWith('m1');
  });

  it('names a take so it cannot collide with another language of the same segment', async () => {
    // The uploaded file name is what the media cache is keyed on: `dataPath`
    // resolves a mediafile's audioUrl to `<offlineData>/media/<basename>`, so
    // two takes that upload under one name share one cached file and the first
    // one downloaded is what plays. Segment index and source version were in
    // the name but the step language was not, so Hebrew segment 1 and Sena
    // segment 1 were the same file (TT-7643).
    const { rerender } = await mountAndPlay();
    const senaName = harness.controlsProps?.defaultFilename as string;
    expect(senaName).toContain('seh');

    ctx.currentstep = 'step-hebrew';
    await act(async () => {
      rerender(ui());
    });
    await waitFor(() =>
      expect(harness.controlsProps?.defaultFilename).not.toEqual(senaName)
    );
    expect(harness.controlsProps?.defaultFilename).toContain('he');
  });

  it('records against the language of the step now showing', async () => {
    const { rerender } = await mountAndPlay();
    expect(harness.controlsProps?.languagebcp47).toBe('Sena|seh');

    ctx.currentstep = 'step-hebrew';
    await act(async () => {
      rerender(ui());
    });
    await waitFor(() =>
      expect(harness.controlsProps?.languagebcp47).toBe('Hebrew|he')
    );
  });
});
