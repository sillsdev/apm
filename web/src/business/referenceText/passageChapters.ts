import { PassageD } from '../../model';
import { chaptersInRange, planPassage } from './passageText';
import { ReferenceText } from './referenceText';

/** One chapter of a Reference Text, named as HelloAO names it. */
export interface ReferenceTextChapter {
  id: string;
  /** USFM code */
  book: string;
  chapter: number;
}

/** Where a chapter is kept, under the API and the offline data folder. */
export const chapterFile = ({ id, book, chapter }: ReferenceTextChapter) =>
  `${id}/${book}/${chapter}.simple.json`;

/** The chapters the passages read from the Reference Texts, each once. */
export const passageChapters = (
  passages: PassageD[],
  referenceTexts: ReferenceText[]
): ReferenceTextChapter[] => {
  const chapters = new Map<string, ReferenceTextChapter>();
  for (const referenceText of referenceTexts)
    for (const passage of passages) {
      const plan = planPassage(passage, referenceText);
      if (plan.status !== 'fetch') continue;
      for (const chapter of chaptersInRange(plan.range)) {
        const value = { id: referenceText.id, book: plan.book, chapter };
        chapters.set(chapterFile(value), value);
      }
    }
  return [...chapters.values()];
};
