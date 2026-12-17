import type { IRegion } from '../crud/useWavesurferRegions';
import { mergeVerseLabels } from './mergeVerseLabels';
import { roundToFiveDecimals } from './roundToFiveDecimals';

type Span = Pick<IRegion, 'start' | 'end'>;

/**
 * The verses that start inside `region`, as one label. A short verse shares
 * a region with the next one, so both must show (TT-7786).
 */
export function verseRangeLabel(region: Span, verses: IRegion[]): string {
  const start = roundToFiveDecimals(region.start);
  const end = roundToFiveDecimals(region.end);
  return verses
    .filter((v) => {
      const verseStart = roundToFiveDecimals(v.start);
      return verseStart >= start && verseStart < end;
    })
    .sort((a, b) => a.start - b.start)
    .reduce((label, v) => mergeVerseLabels(label, v.label ?? ''), '');
}
