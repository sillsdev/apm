import path from 'path-browserify';
import { MediaFileD } from '../model';
import { mediaFileName } from '../crud/media';
import { extensionFromAudioContentType } from '../utils/mimeTypes';

/** The media file's name, plus an extension from its content type when it has none. */
export const downloadMediaFileName = (mediaRec: MediaFileD): string => {
  const name = mediaFileName(mediaRec);
  if (path.extname(name)) return name;
  const ext = extensionFromAudioContentType(
    mediaRec?.attributes?.contentType ?? ''
  );
  return ext ? `${name}.${ext}` : name;
};
