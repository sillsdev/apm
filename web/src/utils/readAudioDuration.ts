/** Give up on files the browser can't read, so an upload never waits on it. */
const READ_TIMEOUT_MS = 10000;

/**
 * The length in seconds the browser reports for a media file, or 0 when it
 * can't tell (unreadable, or a stream with no length such as MediaRecorder webm).
 */
export const readAudioDuration = (blob: Blob): Promise<number> =>
  new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio();
    const done = (seconds: number) => {
      clearTimeout(timer);
      audio.onloadedmetadata = null;
      audio.onerror = null;
      audio.removeAttribute('src');
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(seconds) && seconds > 0 ? seconds : 0);
    };
    const timer = setTimeout(() => done(0), READ_TIMEOUT_MS);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => done(audio.duration);
    audio.onerror = () => done(0);
    audio.src = url;
  });
