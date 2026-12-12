/**
 * Whole seconds to store as a mediafile's duration. Audio shorter than a
 * second still counts as 1, so it never reads as missing (TT-6545).
 */
export const storedDuration = (seconds: number): number =>
  Number.isFinite(seconds) && seconds > 0
    ? Math.max(1, Math.floor(seconds))
    : 0;
