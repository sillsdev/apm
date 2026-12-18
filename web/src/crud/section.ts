import { Section, Passage, User, BookName } from '../model';
import { parseRef, passageBook } from './passage';
import { related } from './related';
import { numCompare } from '../utils/sort';
import { positiveWholeOnly } from '../utils/positiveWholeOnly';

function sectionReviewer(s: Section, users: Array<User>) {
  const user = users.filter((u) => u.id === related(s, 'editor'));
  return user.length > 0 ? user[0] : null;
}
export function sectionEditorName(s: Section, users: Array<User>) {
  const user = sectionReviewer(s, users);
  return user?.attributes?.name || '';
}
function sectionTranscriber(s: Section, users: Array<User>) {
  const user = users.filter((u) => u.id === related(s, 'transcriber'));
  return user.length > 0 ? user[0] : null;
}
export function sectionTranscriberName(s: Section, users: Array<User>) {
  const user = sectionTranscriber(s, users);
  return user?.attributes?.name || '';
}

export function paddedSectionNumber(section: Section) {
  const num = positiveWholeOnly(section?.attributes?.sequencenum);
  return num ? num.padStart(3, ' ') : '';
}

export function sectionNumber(
  section: Section,
  sectionMap?: Map<number, string>
) {
  const sectionIdent = sectionMap?.get(section?.attributes?.sequencenum);
  if (sectionIdent) {
    return `${sectionIdent} `;
  }
  return paddedSectionNumber(section);
}
export function sectionCompare(a: Section, b: Section) {
  return numCompare(a.attributes.sequencenum, b.attributes.sequencenum);
}
export function sectionRef(
  a: Section,
  passages: Passage[],
  bookData: BookName[]
) {
  let start: Passage | undefined;
  let end: Passage | undefined;
  if (passages.length > 0) {
    start = passages[0];
    end = passages[passages.length - 1];
    parseRef(start);
    parseRef(end);
  }
  return start?.attributes.startChapter && end?.attributes.startChapter
    ? `${passageBook(start, bookData)} ${start.attributes.startChapter}:${
        start.attributes.startVerse
      }-${
        end.attributes.endChapter !== start.attributes.startChapter
          ? end.attributes.endChapter?.toString() + ':'
          : ''
      }${end.attributes.endVerse}`
    : undefined;
}

/* Show the section name if given, otherwise fall back to the sequence (e.g. M3 S1) */
export function sectionNameOrNumber(
  section: Section,
  sectionMap?: Map<number, string>
) {
  const name = section?.attributes?.name?.trim();
  return name || sectionNumber(section, sectionMap).trim();
}

// TODO cleanup: should sectionNameOrNumber and sectionLabel be unified? This is a UX question
/** Section label: its name, else "<organizedBy> <sequencenum>" (e.g. "Section 3"). */
export function sectionLabel(section: Section, organizedBy: string): string {
  return (
    section?.attributes?.name ||
    `${organizedBy} ${section?.attributes?.sequencenum}`
  );
}

/* build the section name = sequence + name */
export function sectionDescription(
  section: Section,
  sectionMap?: Map<number, string>,
  passage?: Passage
) {
  const name = section?.attributes?.name || '';
  const passNum = passage
    ? `${positiveWholeOnly(passage.attributes?.sequencenum)}`
    : '';
  let passIdent = sectionNumber(section, sectionMap);
  if (passNum) {
    passIdent += passIdent ? '.' + passNum : passNum;
  }
  if (passIdent) {
    passIdent += '\u00A0\u00A0';
  }
  return passIdent + name;
}
