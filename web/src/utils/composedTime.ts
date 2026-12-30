/** How one replacement shifts the audio after it, as composeReplacements gives it. */
export interface OffsetEntry {
  composedStart: number;
  composedEnd: number;
  offset: number;
}

/** Map a time in composed-audio space back to original-passage time. */
export function composedToOriginalTime(
  t: number,
  offsetMap: OffsetEntry[]
): number {
  let prevOffset = 0;
  for (const entry of offsetMap) {
    if (t < entry.composedStart) return t - prevOffset;
    if (t < entry.composedEnd) return entry.composedStart - prevOffset;
    prevOffset = entry.offset;
  }
  return t - prevOffset;
}

/** Map a time in original-passage space to composed-audio time. */
export function originalToComposedTime(
  t: number,
  offsetMap: OffsetEntry[]
): number {
  let prevOffset = 0;
  for (const entry of offsetMap) {
    const originalStart = entry.composedStart - prevOffset;
    if (t <= originalStart) return t + prevOffset;
    prevOffset = entry.offset;
  }
  return t + prevOffset;
}
