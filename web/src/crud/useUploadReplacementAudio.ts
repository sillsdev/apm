import { RecordKeyMap } from '@orbit/records';

import { useGlobal } from '../context/useGlobal';
import { extensionFromAudioContentType } from '../utils/mimeTypes';
import { MediaReplacementRestore } from './addMediaReplacement';
import { ArtifactTypeSlug } from './artifactTypeSlug';
import { remoteIdGuid } from './remoteId';
import { useArtifactType } from './useArtifactType';
import { useMediaUpload } from './useMediaUpload';

interface IOptions {
  /** Show the busy screen and the upload's messages. */
  showProgress?: boolean;
}

/** For a caller that saves as part of the upload. */
interface ISaveWithUpload {
  /** Runs once the audio is uploaded, with its media file's local id. */
  onUploaded: (mediaId: string) => Promise<void>;
  /** Lets a Retry of a failed upload finish the save. */
  restore: MediaReplacementRestore;
}

interface IUpload {
  save?: ISaveWithUpload;
  mediaId?: string;
}

/**
 * Returns a method that uploads a replacement's audio and resolves its media
 * file's local id. It rejects if the upload failed. Await each upload before
 * starting the next one.
 */
export const useUploadReplacementAudio = (
  passageId: string,
  { showProgress = false }: IOptions = {}
) => {
  const [memory] = useGlobal('memory');
  const artifactId = useArtifactType().getTypeId(
    ArtifactTypeSlug.Replacement
  ) as string;
  // The upload in progress. The upload callbacks below come from the same
  // render as the returned method, so they see what it stores here.
  let current: IUpload | undefined;

  const upload = useMediaUpload({
    // The title, speaker and note go on the audio when its replacement is saved.
    fields: { artifactId, passageId },
    noBusy: !showProgress,
    skipImportExportWait: !showProgress,
    pendingRestore: () => current?.save?.restore,
    afterUploadCb: async (uploadedId) => {
      if (!uploadedId || !current) return; // The upload failed, so it rejects.
      // Online this is the server id, so look up the local one.
      current.mediaId =
        remoteIdGuid('mediafile', uploadedId, memory.keyMap as RecordKeyMap) ||
        uploadedId;
      await current.save?.onUploaded(current.mediaId);
    },
  });

  return async (audio: Blob, save?: ISaveWithUpload) => {
    if (!artifactId) throw new Error('no replacement type');

    const uploading: IUpload = { save };
    current = uploading;
    const ext = extensionFromAudioContentType(audio.type) ?? 'wav';
    const fileName = `replacement-${crypto.randomUUID()}.${ext}`;
    const file = new File([audio], fileName, { type: audio.type });
    await upload([file], !showProgress);
    if (!uploading.mediaId) throw new Error('replacement audio not uploaded');
    return uploading.mediaId;
  };
};
