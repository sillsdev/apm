import {
  getSegments,
  NamedRegions,
  updateSegments,
} from '../../utils/namedSegments';
import { ignoreVs } from '../../utils/ignoreVs';
import { tryParseJSON } from '../../utils/tryParseJson';
import { verseHasWords } from '../../components/PassageDetail/transcribe/insertAsrText';

/**
 * What a transcription request asked for. Kept on the recording after a run
 * finishes, so a later run can tell whether the user changed the model
 * (TT-7856). `method` is the method sent, or undefined for the default.
 */
export interface AsrRunRecord {
  iso: string;
  method?: string;
  phonetic: boolean;
  romanize: boolean;
}

/** The record saved on a recording's segments, if any. */
export function storedAsrRun(
  segments: string | undefined
): AsrRunRecord | undefined {
  const raw = getSegments(NamedRegions.AsrRun, segments || '{}');
  const json = tryParseJSON(raw) as Partial<AsrRunRecord> | undefined;
  if (!json || typeof json.iso !== 'string') return undefined;
  return {
    iso: json.iso,
    method: typeof json.method === 'string' ? json.method : undefined,
    phonetic: Boolean(json.phonetic),
    romanize: Boolean(json.romanize),
  };
}

/** Segments with the record of this run saved on them. */
export function withAsrRun(segments: string, run: AsrRunRecord): string {
  return updateSegments(NamedRegions.AsrRun, segments, JSON.stringify(run));
}

/**
 * True when this run asks for something other than the run that made the
 * recording's transcription. A recording with no record was transcribed
 * before records were kept, when there was only the default model, so only
 * a chosen method counts as a change.
 */
export function asrRunChanged(
  stored: AsrRunRecord | undefined,
  run: AsrRunRecord
): boolean {
  if (!stored) return run.method !== undefined;
  return (
    stored.iso !== run.iso ||
    stored.method !== run.method ||
    stored.phonetic !== run.phonetic ||
    stored.romanize !== run.romanize
  );
}

/**
 * The transcription has words, and every timed verse has words after its
 * marker. A transcription with some verses still empty is not complete:
 * a run fills them in (TT-7856 story 4).
 */
export function transcriptionComplete(
  transcription: string,
  verses: string[]
): boolean {
  if (!ignoreVs(transcription)?.trim()) return false;
  return verses.every((verse) => verseHasWords(transcription, verse));
}
