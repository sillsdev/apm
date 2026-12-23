import { tryParseJSON } from './tryParseJson';
import {
  INamedRegion,
  IRegion,
  parseRegions,
} from '../crud/useWavesurferRegions';

export enum NamedRegions {
  Transcription = 'Transcription',
  BackTranslation = 'BT',
  Clause = 'clause',
  ProjectResource = 'ProjRes',
  Verse = 'Verse',
  TRTask = 'TRTask',
  /** The ASR settings of the last finished run on a recording (TT-7856). */
  AsrRun = 'AsrRun',
  Infilling = 'Infilling',
}
export function updateSegments(
  name: string,
  allsegs: string,
  fornamesegs: string
): string {
  const json = tryParseJSON(allsegs);
  if (Array.isArray(json)) {
    const index = json.findIndex((j) => j['name'] === name);
    if (index >= 0) {
      if (fornamesegs) {
        json[index]['regionInfo'] = fornamesegs;
      } else {
        json.splice(index, 1); //remove it
      }
    } else {
      json.push({ name: name, regionInfo: fornamesegs });
    }
    return JSON.stringify(json);
  } else if (
    !allsegs ||
    allsegs.length === 0 ||
    name === NamedRegions.Transcription
  )
    return JSON.stringify([{ name: name, regionInfo: fornamesegs }]);

  return JSON.stringify([
    { name: name, regionInfo: fornamesegs },
    { name: NamedRegions.Transcription, regionInfo: allsegs },
  ]);
}

export function getSegments(name: string, segments: string): string {
  const json = tryParseJSON(segments);
  if (Array.isArray(json)) {
    const thisone = json.find((j) => j['name'] === name) as INamedRegion;
    if (thisone?.regionInfo) {
      const ri = thisone?.regionInfo;
      if (typeof ri === 'object') return JSON.stringify(ri);
      return thisone.regionInfo.toString();
    }
    return '{}';
  }
  //old style
  if (name === NamedRegions.Transcription) return segments;
  return '{}';
}

/** True when a recording's segments hold a transcription task to resume. */
export function hasTranscriptionTask(segments: string | undefined): boolean {
  return getSegments(NamedRegions.TRTask, segments || '{}') !== '{}';
}

export function getSortedRegions(segments: string): IRegion[] {
  return parseRegions(segments).regions.sort((i, j) => i.start - j.start);
}
