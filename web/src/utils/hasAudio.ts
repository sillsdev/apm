/** Cutting away all the audio leaves an empty blob, which must not be stored (TT-6545). */
export const hasAudio = (blob: Blob | null | undefined): blob is Blob =>
  Boolean(blob && blob.size > 0);
