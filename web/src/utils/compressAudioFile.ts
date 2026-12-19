import { extensionFromAudioContentType } from './mimeTypes';
import {
  convertToFormat,
  DEFAULT_COMPRESSED_MIME,
} from '../crud/convertToWebM';
import { toError } from './toError';

/**
 * The audio as an upload stores it: unchanged for WAV, otherwise converted to
 * `mimeType` (compressed by default). If the conversion fails, `onError` gets
 * the error and the original file is kept.
 */
export async function compressAudioFile(
  file: File,
  mimeType: string | undefined,
  onError: (err: Error) => void
): Promise<File> {
  if (mimeType === 'audio/wav') return file;
  const type = mimeType ?? DEFAULT_COMPRESSED_MIME;
  if (file.type === type) return file;
  try {
    const blob = await convertToFormat(file, mimeType);
    const ext = extensionFromAudioContentType(type);
    const name = file.name.replace(/\.[^.]*$/, '') + `.${ext}`;
    return new File([blob], name, { type });
  } catch (err) {
    onError(toError(err));
    return file;
  }
}
