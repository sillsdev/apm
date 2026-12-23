import { MainAPI } from '@model/main-api';
const ipc = window?.api as MainAPI;

interface MimeMap {
  [key: string]: string;
}

export const mimeMap: MimeMap = {
  mp3: 'audio/mpeg',
  webm: 'audio/webm;codecs=opus',
  mka: 'audio/webm;codecs=pcm',
  wav: 'audio/wav',
  m4a: 'audio/x-m4a',
  ogg: 'audio/ogg;codecs=opus',
  itf: 'application/itf',
  ptf: 'application/ptf',
  jpg: 'image/jpeg',
  svg: 'image/svg+xml',
  png: 'image/png',
};

const urlType = (url: string): string => {
  const ext = url.split('.').pop() || '';
  return mimeMap[ext] || 'application/octet-stream';
};

export const loadBlob = async (
  url: string,
  setBlob: (urlorError: string, blob: Blob | undefined) => void
): Promise<void> => {
  if (!url) return;
  loadBlobAsync(url)
    .then((blob) => setBlob(url, blob))
    .catch((e) => setBlob(e?.message || e.toString(), undefined));
};
const isNonRetryableBlobFetchError = (message: string): boolean =>
  message.includes('403') ||
  message.includes('404') ||
  message.includes('NoSuchKey');

const isFetchableUrl = (url: string): boolean =>
  /^(https?|blob|data):/.test(url);

export const loadBlobAsync = async (url: string): Promise<Blob | undefined> => {
  if (!url) return;
  // Only Electron can read a non-URL path. On web, ipc is undefined and the
  // read would quietly yield a 0-byte Blob. A local-media: path from
  // useFetchUrlNow must be resolved with useLoadMediaBlob instead.
  if (!isFetchableUrl(url) && !ipc) {
    throw new Error(`Cannot read "${url.split('?')[0]}" on web`);
  }
  let iTries = 5;
  let lastErr = '';
  while (iTries) {
    try {
      // blob:/data: urls (web Local Media Blob playback) are fetchable; only
      // file paths go through Electron ipc. Sending a blob: url to ipc on web
      // yields an empty Blob and "EncodingError: Unable to decode audio data".
      if (isFetchableUrl(url)) {
        const r = await fetch(url);
        if (!r.ok) {
          const safeUrl = url.split('?')[0];
          const text = await r.text();
          const detail = (text || '').trim();
          const clipped =
            detail.length > 500 ? `${detail.slice(0, 500)}…` : detail;
          throw new Error(
            clipped
              ? `download failed: ${safeUrl} (${r.status} ${r.statusText}): ${clipped}`
              : `${r.status} ${r.statusText}`
          );
        }
        const blob = await r.blob();
        return blob;
      } else {
        const source = await ipc?.read(
          decodeURIComponent(url.replace(`file://`, ``))
        );
        return new Blob([new Uint8Array(source as Uint8Array)], {
          type: urlType(url),
        });
      }
    } catch (errResult: unknown) {
      const err = errResult as Error;
      if (isNonRetryableBlobFetchError(err.message)) throw err;
      //wait
      await new Promise((resolve) => setTimeout(resolve, 1000));
      lastErr = err.message;
    }
    iTries--;
  }
  throw lastErr;
};
export default loadBlob;
