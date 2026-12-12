import { mergeVerseLabels } from './mergeVerseLabels';

interface LabeledSpan {
  start: number;
  end: number;
  label?: string;
}

const round = (n: number) => Math.round(n * 100000) / 100000;

/**
 * Label for an auto-segmented region: the range of verses that start inside
 * it. A verse shorter than the minimum segment length shares a region with
 * the next verse, and labelling by the start alone dropped that next verse
 * (TT-7786). A region that starts mid-verse and holds no verse start stays
 * unlabelled.
 */
export function verseRangeLabel(
  region: LabeledSpan,
  verses: LabeledSpan[]
): string {
  const start = round(region.start);
  const end = round(region.end);
  return verses
    .filter((v) => round(v.start) >= start && round(v.start) < end)
    .sort((a, b) => a.start - b.start)
    .reduce((label, v) => mergeVerseLabels(label, v.label ?? ''), '');
}
