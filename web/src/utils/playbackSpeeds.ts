// TT-7986: steps between 1x and 2x, because 2x was too fast to be the next step.
export const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 3];

/** The next speed up, wrapping from the fastest back to the slowest. */
export const nextPlaybackSpeed = (rate: number) =>
  PLAYBACK_SPEEDS.find((s) => s > rate) ?? PLAYBACK_SPEEDS[0];
