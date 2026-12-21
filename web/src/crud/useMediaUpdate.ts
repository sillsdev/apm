import { useContext } from 'react';
import { RecordTransformBuilder } from '@orbit/records';
import { useGlobal } from '../context/useGlobal';
import { TokenContext } from '../context/TokenProvider';
import { MediaFileD } from '../model';
import { UpdateLastModifiedBy } from '../model/baseModel';
import { uploadFile, writeFileLocal } from '../store/upload/actions';
import { logError, Severity } from '../utils';
import { compressAudioFile } from '../utils/compressAudioFile';
import { axiosGet } from '../utils/axios';
import { evictMediaCache } from '../utils/evictMediaCache';

/**
 * Replaces the audio of a media file that already exists, keeping its record:
 * the counterpart to creating one with useMediaUpload. `mimeType` works as it
 * does there.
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
    const response = (await axiosGet(
      `mediafiles/${remoteId}/puturl`,
      undefined,
      accessToken
    )) as { data: { attributes: { 'audio-url': string } } };
    const putUrl = response.data.attributes['audio-url'];
    await uploadFile({ ...media.attributes, audioUrl: putUrl }, file, reporter);
  };

  /** Write the audio to a new local file and point the local record at it. */
  const updateLocal = async (media: MediaFileD, file: File) => {
    const { relativeMediaPath } = await writeFileLocal(file);
    await memory.update((t: RecordTransformBuilder) => [
      t.replaceAttribute(media, 'audioUrl', relativeMediaPath).toOperation(),
      t.replaceAttribute(media, 'filesize', file.size).toOperation(),
      ...UpdateLastModifiedBy(t, media, user),
    ]);
  };

  /** Gives back the audio as sent, after compression. */
  return async (media: MediaFileD, file: File): Promise<File> => {
    const audio = await compressAudioFile(file, mimeType, (err) =>
      logError(Severity.info, reporter, err)
    );
    const oldAudioUrl = media.attributes.audioUrl;
    const remoteId = media.keys?.remoteId;
    if (remoteId) await updateRemote(media, remoteId, audio);
    else await updateLocal(media, audio);
    // The desktop app caches audio by file name, so drop the old copy.
    await evictMediaCache(oldAudioUrl);
    return audio;
  };
};
