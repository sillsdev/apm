const verseRefPattern = /^(?:(\d+):)?(\d+[a-z]?)$/i;

interface VerseRef {
  chapter?: string;
  verse: string;
}

const parseVerseRef = (text: string): VerseRef | undefined => {
  const match = verseRefPattern.exec(text.trim());
  return match ? { chapter: match[1], verse: match[2] } : undefined;
};

/** Label for two merged segments: `1:67` + `1:68` → `1:67-68` (TT-7786). */
export function mergeVerseLabels(first: string, second: string): string {
  const firstLabel = first.trim();
  const secondLabel = second.trim();
  if (!firstLabel) return secondLabel;
  if (!secondLabel || firstLabel === secondLabel) return firstLabel;

  const [firstStartText, ...firstRest] = firstLabel.split('-');
  const secondParts = secondLabel.split('-');
  const start = parseVerseRef(firstStartText);
  const secondStart = parseVerseRef(secondParts[0]);
  const end = parseVerseRef(secondParts[secondParts.length - 1]);
  const firstIsRef = firstRest.length <= 1 && start;
  // Not a verse pair to join into a range, so keep both rather than lose one.
  if (!firstIsRef || !secondStart || !end || secondParts.length > 2) {
    return `${firstLabel}, ${secondLabel}`;
  }

  const startChapter = start.chapter;
  const endChapter = end.chapter ?? secondStart.chapter ?? startChapter;
  if (startChapter && endChapter && startChapter !== endChapter) {
    return `${startChapter}:${start.verse}-${endChapter}:${end.verse}`;
  }
  return `${firstStartText.trim()}-${end.verse}`;
}
