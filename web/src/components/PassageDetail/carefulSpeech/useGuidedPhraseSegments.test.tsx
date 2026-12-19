import { act, renderHook } from '@testing-library/react';
import { createRef } from 'react';
import { MediaFileD } from '../../../model';
import { WSAudioPlayerControls } from '../../WSAudioPlayer';
import { phraseBtBoundaryRegionName } from './matchesGuidedOutputRow';

/**
 * TT-7643 - a Phrase BT step per language reads its own `BT:<bcp47>` boundary
 * bucket off the same vernacular audio. The reset has to key on that bucket as
 * well as the mediafile, or a step change is rejected as "same audio, nothing
 * to do" and the next language opens on the previous language's boundaries.
 */

const mockSave = jest.fn().mockResolvedValue(undefined);
jest.mock('../Internalization/useProjectSegmentSave', () => ({
  useProjectSegmentSave: () => mockSave,
}));

import { useGuidedPhraseSegments } from './useGuidedPhraseSegments';

const bucket = (name: string, regions: { start: number; end: number }[]) => ({
  name,
  regionInfo: JSON.stringify({ params: {}, regions }),
});

const SENA = [{ start: 0, end: 11 }];
const HEBREW = [
  { start: 0, end: 4 },
  { start: 4, end: 9 },
];

const mediafile = {
  id: 'mf-vern',
  type: 'mediafile',
  attributes: {
    segments: JSON.stringify([
      bucket(phraseBtBoundaryRegionName('seh'), SENA),
      bucket(phraseBtBoundaryRegionName('he'), HEBREW),
    ]),
  },
  relationships: {},
} as unknown as MediaFileD;

const controlsRef = createRef<WSAudioPlayerControls>() as React.RefObject<
  WSAudioPlayerControls | undefined
> as React.RefObject<WSAudioPlayerControls | null>;

const regionsOf = (json: string) =>
  (JSON.parse(json) as { regions?: { start: number; end: number }[] }).regions;

describe('useGuidedPhraseSegments - reset scope', () => {
  beforeEach(() => mockSave.mockClear());
  it('re-reads boundaries when the language bucket changes on the same audio', () => {
    const { result, rerender } = renderHook(
      ({ namedRegion }: { namedRegion: string }) =>
        useGuidedPhraseSegments(mediafile, controlsRef, { namedRegion }),
      { initialProps: { namedRegion: phraseBtBoundaryRegionName('seh') } }
    );

    act(() => result.current.resetForScope(mediafile.id));
    expect(regionsOf(result.current.phraseSegs.segments)).toEqual(SENA);

    // Same vernacular, next language's step.
    rerender({ namedRegion: phraseBtBoundaryRegionName('he') });
    act(() => result.current.resetForScope(mediafile.id));
    expect(regionsOf(result.current.phraseSegs.segments)).toEqual(HEBREW);
  });

  it('stays put when neither the audio nor the bucket moved', () => {
    const { result } = renderHook(() =>
      useGuidedPhraseSegments(mediafile, controlsRef, {
        namedRegion: phraseBtBoundaryRegionName('he'),
      })
    );

    act(() => result.current.resetForScope(mediafile.id));
    act(() =>
      result.current.setPhraseSegsForCurrentMedia('{"params":{},"regions":[]}')
    );
    // A repeat call must not undo work done since - the guard that keeps
    // StrictMode's double-invoke from clobbering a started pass (TT-7360).
    act(() => result.current.resetForScope(mediafile.id));
    expect(regionsOf(result.current.phraseSegs.segments)).toEqual([]);
  });
});

describe('useGuidedPhraseSegments - never fewer than one segment (TT-7733)', () => {
  beforeEach(() => mockSave.mockClear());
  const emptyJson = '{"params":{},"regions":[]}';
  const playerWith = (regionsJson: string, duration = 12) =>
    ({
      current: {
        isReady: () => true,
        getDuration: () => duration,
        runAutoSegment: jest.fn().mockResolvedValue(0),
        getRegionsJson: () => regionsJson,
        loadRegionsJson: jest.fn(),
      },
    }) as unknown as React.RefObject<WSAudioPlayerControls | null>;

  it('turns an empty result into one full-length segment, saved', async () => {
    const playerRef = playerWith(emptyJson);
    const { result } = renderHook(() =>
      useGuidedPhraseSegments(mediafile, playerRef, {
        namedRegion: phraseBtBoundaryRegionName('he'),
      })
    );
    act(() => result.current.resetForScope(mediafile.id));

    let outcome: string | false = false;
    await act(async () => {
      outcome = await result.current.resegmentWithParams({} as never);
    });

    expect(outcome).not.toBe(false);
    expect(regionsOf(result.current.phraseSegs.segments)).toEqual([
      { start: 0, end: 12, label: '' },
    ]);
    expect(mockSave).toHaveBeenCalledTimes(1);
  });

  it('stretches a partial single segment to the full length', async () => {
    const playerRef = playerWith(
      '{"params":{},"regions":[{"start":0,"end":8,"label":"1"}]}'
    );
    const { result } = renderHook(() =>
      useGuidedPhraseSegments(mediafile, playerRef, {
        namedRegion: phraseBtBoundaryRegionName('he'),
      })
    );
    await act(async () => {
      await result.current.resegmentWithParams({} as never);
    });
    expect(regionsOf(result.current.phraseSegs.segments)).toEqual([
      { start: 0, end: 12, label: '1' },
    ]);
  });

  it('keeps the segments when there is no usable duration', async () => {
    const playerRef = playerWith(emptyJson, 0);
    const { result } = renderHook(() =>
      useGuidedPhraseSegments(mediafile, playerRef, {
        namedRegion: phraseBtBoundaryRegionName('he'),
      })
    );
    act(() => result.current.resetForScope(mediafile.id));
    let outcome: string | false = '';
    await act(async () => {
      outcome = await result.current.resegmentWithParams({} as never);
    });
    expect(outcome).toBe(false);
    expect(regionsOf(result.current.phraseSegs.segments)).toEqual(HEBREW);
  });

  it('first open with no silence sets up one segment', async () => {
    const blank = {
      id: 'mf-blank',
      type: 'mediafile',
      attributes: { segments: '[]' },
      relationships: {},
    } as unknown as MediaFileD;
    const playerRef = playerWith(emptyJson);
    const { result } = renderHook(() =>
      useGuidedPhraseSegments(blank, playerRef, {
        namedRegion: phraseBtBoundaryRegionName('he'),
      })
    );
    let ok = false;
    await act(async () => {
      ok = await result.current.ensureSegments();
    });
    expect(ok).toBe(true);
    expect(regionsOf(result.current.phraseSegs.segments)).toEqual([
      { start: 0, end: 12, label: '' },
    ]);
  });

  describe('reopening a single segment that equals the verse', () => {
    const wholeVerse = [{ start: 0, end: 12, label: '1' }];
    const reopen = async (saved: object) => {
      const mf = {
        id: 'mf-verse',
        type: 'mediafile',
        attributes: {
          segments: JSON.stringify([
            {
              name: 'Verse',
              regionInfo: JSON.stringify({ params: {}, regions: wholeVerse }),
            },
            {
              name: phraseBtBoundaryRegionName('he'),
              regionInfo: JSON.stringify(saved),
            },
          ]),
        },
        relationships: {},
      } as unknown as MediaFileD;
      const playerRef = playerWith(emptyJson);
      const { result } = renderHook(() =>
        useGuidedPhraseSegments(mf, playerRef, {
          namedRegion: phraseBtBoundaryRegionName('he'),
          constrainAutoSegmentWithVerses: true,
          shouldReseedFromVerses: true,
        })
      );
      await act(async () => {
        await result.current.ensureSegments();
      });
      return playerRef.current as unknown as { runAutoSegment: jest.Mock };
    };

    it('does not reseed a user-chosen segment', async () => {
      const ctrl = await reopen({
        params: { userSegmented: true },
        regions: wholeVerse,
      });
      expect(ctrl.runAutoSegment).not.toHaveBeenCalled();
    });

    it('still reseeds a copy of Mark Verses', async () => {
      const ctrl = await reopen({ params: {}, regions: wholeVerse });
      expect(ctrl.runAutoSegment).toHaveBeenCalled();
    });
  });
});
