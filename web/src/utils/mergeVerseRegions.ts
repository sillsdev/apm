import type { IRegion } from '../crud/useWavesurferRegions';
import { verseRangeLabel } from './verseRangeLabel';

const round = (n: number) => Math.round(n * 100000) / 100000;

/**
 * Combine auto-segmented regions with the marked verse regions: every verse
 * boundary is kept, and auto boundaries closer than `minLen` to the previous
 * boundary are absorbed.
 */
export function mergeVerseRegions(
  autosegs: IRegion[],
  versesegs: IRegion[],
  minLen: number
): IRegion[] {
  if (!versesegs.length) return autosegs;
  if (!autosegs.length) return versesegs;
  const boundaries = new Set<number>();
  versesegs.forEach((r) => {
    boundaries.add(round(r.start));
    boundaries.add(round(r.end));
  });
  autosegs.forEach((r) => {
    boundaries.add(round(r.start));
    boundaries.add(round(r.end));
  });

  const sortedBoundaries = Array.from(boundaries).sort((a, b) => a - b);
  const fromVerses = (position: number) =>
    versesegs.some(
      (v) => round(v.start) === position || round(v.end) === position
    );
  const result: IRegion[] = [];
  let start = sortedBoundaries[0];

  for (let i = 1; i < sortedBoundaries.length; i++) {
    const end = sortedBoundaries[i];
    if (end - start >= minLen) {
      result.push({ start, end, label: '' });
      start = end;
    } else if (result.length > 0 && !fromVerses(start)) {
      // A too-short gap is absorbed into the previous region, but the first
      // gap has no previous region to absorb it (TT-7583). Skipping leaves
      // `start` put: the gap joins the next region.
      result[result.length - 1].end = end;
      start = end;
    }
  }
  // Label once the ends are final: absorbing a gap moves a region's end.
  return result.map((r) => ({ ...r, label: verseRangeLabel(r, versesegs) }));
}
