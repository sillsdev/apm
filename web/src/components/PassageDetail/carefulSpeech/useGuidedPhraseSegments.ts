import { useCallback, useRef, useState } from 'react';
import {
  IRegion,
  IRegionParams,
  parseRegions,
} from '../../../crud/useWavesurferRegions';
import { WSAudioPlayerControls } from '../../WSAudioPlayer';
import {
  getSegments,
  NamedRegions,
  updateSegments,
} from '../../../utils/namedSegments';
import { boldDefaultSegParams } from './boldCarefulSpeechSegParams';
import {
  atLeastWholeRecording,
  hasPhraseRegions,
  regionBoundariesEqual,
  regionsJsonFromList,
} from './carefulSpeechBoundary';
import { MediaFileD } from '../../../model';
import { useProjectSegmentSave } from '../Internalization/useProjectSegmentSave';
import { SuggestedSegments } from '../../../business/player/usePlayerLogic';

/** True when the user chose these boundaries (Fewer/More, edits), as opposed
 *  to a copy of Mark Verses; those must survive reopening (TT-7733). */
function isUserSegmented(regionJson: string): boolean {
  try {
    const parsed = JSON.parse(regionJson) as {
      params?: { userSegmented?: boolean };
    };
    return parsed.params?.userSegmented === true;
  } catch {
    return false;
  }
}

function markUserSegmented(regionJson: string): string {
  try {
    const parsed = JSON.parse(regionJson) as {
      params?: object;
      regions?: IRegion[];
    };
    return regionsJsonFromList(parsed.regions ?? [], {
      ...parsed.params,
      userSegmented: true,
    });
  } catch {
    return regionJson;
  }
}

export interface GuidedPhraseSegmentsOptions {
  /** Named-region bucket key (may be `BT:en`, not only NamedRegions enum). */
  namedRegion: string;
  /** When empty, try this bucket (e.g. legacy `BT`). */
  fallbackNamedRegion?: string;
  singleSegmentMode?: boolean;
  /** When false (Retell), never read/write vernacular named regions. */
  persistSegments?: boolean;
  /** Merge Mark Verses into auto-segment when reseeding. */
  constrainAutoSegmentWithVerses?: boolean;
  /** When true with constrain, re-auto-segment empty or verse-identical BT. */
  shouldReseedFromVerses?: boolean;
}

export function useGuidedPhraseSegments(
  mediafile: MediaFileD | undefined,
  controlsRef: React.RefObject<WSAudioPlayerControls | null>,
  options: GuidedPhraseSegmentsOptions
) {
  const {
    namedRegion,
    fallbackNamedRegion,
    singleSegmentMode = false,
    persistSegments = true,
    constrainAutoSegmentWithVerses = false,
    shouldReseedFromVerses = false,
  } = options;
  const projectSegmentSave = useProjectSegmentSave();
  const [phraseSegs, setPhraseSegs] = useState<SuggestedSegments>({
    mediaId: '',
    segments: '{}',
  });
  const phraseSegString = phraseSegs.segments;
  // Tag each segmentation with the media showing when it was set, so the
  // player never paints it onto a different recording (TT-7661).
  const mediaIdRef = useRef(mediafile?.id ?? '');
  mediaIdRef.current = mediafile?.id ?? '';
  const setPhraseSegsForCurrentMedia = useCallback(
    (segments: string) =>
      setPhraseSegs({ mediaId: mediaIdRef.current, segments }),
    []
  );
  const [bootstrapped, setBootstrapped] = useState(false);
  const bootstrapInProgress = useRef(false);
  const scopeRef = useRef<string | undefined>(undefined);

  const persistSegmentBucket = useCallback(
    async (
      name: string,
      regionJson: string,
      baseSegments?: string
    ): Promise<string | undefined> => {
      if (!persistSegments || !mediafile) return undefined;
      const prev = baseSegments ?? mediafile.attributes?.segments ?? '[]';
      const segments = updateSegments(name, prev, regionJson);
      await projectSegmentSave({ media: mediafile, segments });
      return segments;
    },
    [mediafile, projectSegmentSave, persistSegments]
  );

  const readRegionJson = useCallback(
    (allSegs: string): string => {
      const primary = getSegments(namedRegion, allSegs);
      if (hasPhraseRegions(primary)) return primary;
      if (fallbackNamedRegion) {
        const fallback = getSegments(fallbackNamedRegion, allSegs);
        if (hasPhraseRegions(fallback)) return fallback;
      }
      return primary;
    },
    [namedRegion, fallbackNamedRegion]
  );

  const hydrateFromMediafile = useCallback(() => {
    if (!mediafile) return;
    if (!persistSegments && singleSegmentMode) return;
    const allSegs = mediafile.attributes?.segments ?? '[]';
    const regionJson = readRegionJson(allSegs);
    if (hasPhraseRegions(regionJson)) setPhraseSegsForCurrentMedia(regionJson);
  }, [
    setPhraseSegsForCurrentMedia,
    mediafile,
    persistSegments,
    singleSegmentMode,
    readRegionJson,
  ]);

  /**
   * Re-read boundaries for the scope now showing, unless it is the one already
   * loaded.
   *
   * The bucket is part of that scope, not just the audio: a team can configure
   * a Phrase BT step per language, and each reads its own `BT:<bcp47>`
   * boundaries off the same vernacular. Keyed on the mediafile alone, a step
   * change was rejected as a no-op and the next language opened on the previous
   * language's phrase boundaries (TT-7643).
   */
  const resetForScope = useCallback(
    (mediafileId: string | undefined) => {
      const scope = `${mediafileId ?? ''}|${namedRegion}`;
      if (scopeRef.current === scope) return;
      scopeRef.current = scope;
      bootstrapInProgress.current = false;
      setBootstrapped(false);
      setPhraseSegsForCurrentMedia('{}');
      if (mediafileId) hydrateFromMediafile();
    },
    [setPhraseSegsForCurrentMedia, hydrateFromMediafile, namedRegion]
  );

  const loadRegionsOnPlayer = useCallback(
    (regionJson: string) => {
      controlsRef.current?.loadRegionsJson?.(regionJson);
      controlsRef.current?.applyRegionColors?.();
    },
    [controlsRef]
  );

  const createSingleSegmentJson = useCallback((): string | false => {
    const ctrl = controlsRef.current;
    if (!ctrl?.isReady()) return false;
    const duration = ctrl.getDuration?.() ?? 0;
    if (duration <= 0) return false;
    const region: IRegion = { start: 0, end: duration, label: '' };
    return regionsJsonFromList([region], boldDefaultSegParams);
  }, [controlsRef]);

  const needsVerseReseed = useCallback(
    (regionJson: string, allSegs: string): boolean => {
      if (!constrainAutoSegmentWithVerses || !shouldReseedFromVerses) {
        return false;
      }
      if (!hasPhraseRegions(regionJson)) return true;
      if (isUserSegmented(regionJson)) return false;
      const verseJson = getSegments(NamedRegions.Verse, allSegs);
      if (!hasPhraseRegions(verseJson)) return false;
      return regionBoundariesEqual(regionJson, verseJson);
    },
    [constrainAutoSegmentWithVerses, shouldReseedFromVerses]
  );

  /** Returns true when phrase regions exist on the player (created or loaded from storage). */
  const ensureSegments = useCallback(async (): Promise<boolean> => {
    const ctrl = controlsRef.current;
    if (!ctrl?.isReady() || !mediafile || bootstrapInProgress.current) {
      return false;
    }
    if (bootstrapped && hasPhraseRegions(phraseSegString)) {
      if (ctrl?.isReady()) {
        loadRegionsOnPlayer(phraseSegString);
      }
      return true;
    }

    bootstrapInProgress.current = true;
    try {
      if (!persistSegments && singleSegmentMode) {
        const single = createSingleSegmentJson();
        if (!single) return false;
        loadRegionsOnPlayer(single);
        setPhraseSegsForCurrentMedia(single);
        setBootstrapped(true);
        ctrl.applyRegionColors?.();
        return true;
      }

      let allSegs = mediafile.attributes?.segments ?? '[]';
      let regionJson = readRegionJson(allSegs);
      const reseed = needsVerseReseed(regionJson, allSegs);

      if (!hasPhraseRegions(regionJson) || reseed) {
        if (singleSegmentMode) {
          const single = createSingleSegmentJson();
          if (!single) return false;
          regionJson = single;
        } else {
          await ctrl.runAutoSegment?.(boldDefaultSegParams as IRegionParams);
          regionJson = ctrl.getRegionsJson?.() ?? '{}';
          const duration = ctrl.getDuration?.() ?? 0;
          const regions = atLeastWholeRecording(
            parseRegions(regionJson).regions,
            duration
          );
          // No audio loaded yet: let the caller's bootstrap poll retry.
          if (regions.length === 0) return false;
          const toSave = regionsJsonFromList(regions, boldDefaultSegParams);
          regionJson = toSave;
        }
        allSegs =
          (await persistSegmentBucket(namedRegion, regionJson, allSegs)) ??
          allSegs;
        loadRegionsOnPlayer(regionJson);
      } else {
        loadRegionsOnPlayer(regionJson);
      }

      if (!hasPhraseRegions(regionJson)) return false;

      setPhraseSegsForCurrentMedia(regionJson);
      setBootstrapped(true);
      ctrl.applyRegionColors?.();
      return true;
    } finally {
      bootstrapInProgress.current = false;
    }
  }, [
    setPhraseSegsForCurrentMedia,
    controlsRef,
    mediafile,
    bootstrapped,
    phraseSegString,
    namedRegion,
    singleSegmentMode,
    persistSegments,
    persistSegmentBucket,
    loadRegionsOnPlayer,
    createSingleSegmentJson,
    needsVerseReseed,
    readRegionJson,
  ]);

  const resegmentWithParams = useCallback(
    async (params: IRegionParams): Promise<string | false> => {
      if (singleSegmentMode) return false;
      const ctrl = controlsRef.current;
      if (!ctrl?.isReady() || !mediafile) return false;
      await ctrl.runAutoSegment?.(params);
      const duration = ctrl.getDuration?.() ?? 0;
      let regions: IRegion[];
      try {
        const parsed = JSON.parse(ctrl.getRegionsJson?.() ?? '{}') as {
          regions?: IRegion[];
        };
        regions = parsed.regions ?? [];
      } catch {
        return false;
      }
      // Fewer Segments never goes below one: no usable result means the whole
      // recording as a single segment, saved like any other (TT-7733).
      regions = atLeastWholeRecording(regions, duration);
      if (regions.length === 0) return false;
      const regionJson = regionsJsonFromList(regions, {
        ...params,
        userSegmented: true,
      });
      await persistSegmentBucket(namedRegion, regionJson);
      setPhraseSegsForCurrentMedia(regionJson);
      loadRegionsOnPlayer(regionJson);
      setBootstrapped(true);
      return regionJson;
    },
    [
      setPhraseSegsForCurrentMedia,
      controlsRef,
      mediafile,
      namedRegion,
      singleSegmentMode,
      persistSegmentBucket,
      loadRegionsOnPlayer,
    ]
  );

  const resetToDefaultSegments = useCallback((): Promise<string | false> => {
    if (singleSegmentMode) {
      const single = createSingleSegmentJson();
      if (!single || !mediafile) return Promise.resolve(false);
      if (!persistSegments) {
        setPhraseSegsForCurrentMedia(single);
        loadRegionsOnPlayer(single);
        setBootstrapped(true);
        return Promise.resolve(single);
      }
      return persistSegmentBucket(namedRegion, single).then((saved) => {
        if (!saved) return false;
        setPhraseSegsForCurrentMedia(single);
        loadRegionsOnPlayer(single);
        setBootstrapped(true);
        return single;
      });
    }
    return resegmentWithParams(boldDefaultSegParams as IRegionParams);
  }, [
    setPhraseSegsForCurrentMedia,
    singleSegmentMode,
    createSingleSegmentJson,
    mediafile,
    persistSegments,
    persistSegmentBucket,
    namedRegion,
    loadRegionsOnPlayer,
    resegmentWithParams,
  ]);

  return {
    phraseSegs,
    setPhraseSegsForCurrentMedia,
    bootstrapped,
    ensureSegments,
    resetForScope,
    resegmentWithParams,
    resetToDefaultSegments,
    persistPhraseSegments: (regionJson: string) =>
      persistSegmentBucket(namedRegion, markUserSegmented(regionJson)),
  };
}
