import { IInfo } from './useFullReference';

/** Whether row `ix` of the chunk grid takes its own audio segment. A passage
 * row does. A section row does only when none of its passages are selected
 * (every flat-plan section); otherwise it is a header spanning its passages. */
export const takesOwnSegment = (info: IInfo[], ix: number) =>
  info[ix]?.passage !== undefined ||
  !info.some(
    (o) => o.passage !== undefined && o.section?.id === info[ix]?.section?.id
  );
