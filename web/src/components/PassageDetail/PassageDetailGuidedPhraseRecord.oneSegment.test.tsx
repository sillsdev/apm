import { act, cleanup, screen, waitFor } from '@testing-library/react';
import {
  harness,
  mountAndSettle,
  resetHarness,
  strings,
  stubControls,
} from './guidedPhraseRecordSpecHarness';

/**
 * TT-7733 - Phrase Back Translate never has fewer than one segment: Fewer
 * Segments stops at one, and removing the only boundary puts it back.
 */
const fewerButton = () =>
  screen.getByRole('button', { name: strings.fewerUnits });

beforeEach(resetHarness);
afterEach(() => cleanup());

describe('PassageDetailGuidedPhraseRecord - one segment minimum (TT-7733)', () => {
  it('enables Fewer when there are several segments', async () => {
    await mountAndSettle();
    expect(fewerButton()).toBeEnabled();
  });

  it('disables Fewer at one segment', async () => {
    harness.regions = [{ start: 0, end: 30, label: '' }];
    await mountAndSettle();
    expect(fewerButton()).toBeDisabled();
  });

  it('puts the segments back when an edit leaves none', async () => {
    await mountAndSettle();
    await waitFor(() => expect(harness.onSegment).toBeDefined());
    stubControls.loadRegionsJson.mockClear();
    harness.regions = [];

    await act(async () => {
      await harness.onSegment?.('{"params":{},"regions":[]}', false);
    });

    expect(stubControls.loadRegionsJson).toHaveBeenCalledTimes(1);
  });
});
