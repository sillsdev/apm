import { useContext } from 'react';
import { HttpStatusCode, isAxiosError } from 'axios';
import { RecordTransformBuilder } from '@orbit/records';
import { useGlobal } from '../context/useGlobal';
import { TokenContext } from '../context/TokenProvider';
import { MediaFileD } from '../model';
import { UpdateLastModifiedBy } from '../model/baseModel';
import { uploadFile, writeFileLocal } from '../store/upload/actions';
import { logError, Severity } from '../utils';
import { compressAudioFile } from '../utils/audioUtils';
import { axiosGet } from '../utils/axios';
import { evictMediaCache } from '../utils/evictMediaCache';

/**
 * Replaces the audio of a media file that already exists, keeping its record:
 * the counterpart to creating one with useMediaUpload. `mimeType` works as it
 * does there. Resolves false when the server no longer has the record, so the
 * caller can create a new one instead; throws on any other failure.
 */
export const useMediaUpdate = (mimeType?: string) => {
  const [memory] = useGlobal('memory');
  const [user] = useGlobal('user');
  const [reporter] = useGlobal('errorReporter');
  const accessToken = useContext(TokenContext)?.state?.accessToken ?? null;

  /** Upload the audio to a fresh upload URL for the server's record. */
  const updateRemote = async (
    media: MediaFileD,
    remoteId: string,
    file: File
  ) => {
    let putUrl: string;
    try {
      const response = (await axiosGet(
        `mediafiles/${remoteId}/puturl`,
        undefined,
        accessToken
      )) as { data: { attributes: { 'audio-url': string } } };
      putUrl = response.data.attributes['audio-url'];
    } catch (err) {
      if (isAxiosError(err) && err.response?.status === HttpStatusCode.NotFound)
        return false;
      throw err;
    }
    await uploadFile({ ...media.attributes, audioUrl: putUrl }, file, reporter);
    return true;
  };

  /** Write the audio to a new local file and point the local record at it. */
  const updateLocal = async (media: MediaFileD, file: File) => {
    const { relativeMediaPath } = await writeFileLocal(file);
    await memory.update((t: RecordTransformBuilder) => [
      t.replaceAttribute(media, 'audioUrl', relativeMediaPath).toOperation(),
      t.replaceAttribute(media, 'filesize', file.size).toOperation(),
      ...UpdateLastModifiedBy(t, media, user),
    ]);
    return true;
  };

  return async (media: MediaFileD, file: File): Promise<boolean> => {
    const audio = await compressAudioFile(file, mimeType, (err) =>
      logError(Severity.info, reporter, err)
    );
    const oldAudioUrl = media.attributes.audioUrl;
    const remoteId = media.keys?.remoteId;
    const updated = remoteId
      ? await updateRemote(media, remoteId, audio)
      : await updateLocal(media, audio);
    // The desktop app caches audio by file name, so drop the old copy.
    if (updated) await evictMediaCache(oldAudioUrl);
    return updated;
  };
};
