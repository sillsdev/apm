import { RecordKeyMap } from '@orbit/records';
import { useDispatch } from 'react-redux';

import { useGlobal } from '../context/useGlobal';
import { MediaFileD, PassageD } from '../model';
import * as actions from '../store';
import { orbitErr } from '../utils/infoMsg';
import { extensionFromAudioContentType } from '../utils/mimeTypes';
import { remoteIdGuid } from './remoteId';
import { findRecord } from './tryFindRecord';
import { audioUrlWithoutSignature } from './unversionedRendering';
import { useMediaUpload } from './useMediaUpload';
import { usePassageUpdate } from './usePassageUpdate';

/**
 * Returns a method that uploads rendered audio as a media file with no
 * passage and stores its url on the passage as the unversioned rendering.
 * Rejects if the upload failed.
 */
export const useSaveRendering = (passageId: string) => {
  const [memory] = useGlobal('memory');
  const dispatch = useDispatch();
  const updatePassage = usePassageUpdate();

  const upload = useMediaUpload({
    fields: { artifactId: null },
    noBusy: true,
    skipImportExportWait: true,
    afterUploadCb: async (uploadedId) => {
      if (!uploadedId) return; // The upload failed and has already said so.
      // Online this is the server id, so look up the local one.
      const mediaId =
        remoteIdGuid('mediafile', uploadedId, memory.keyMap as RecordKeyMap) ||
        uploadedId;
      const media = findRecord(memory, 'mediafile', mediaId) as
        MediaFileD | undefined;
      const passage = findRecord(memory, 'passage', passageId) as
        PassageD | undefined;
      if (!passage) return;
      await updatePassage({
        ...passage,
        attributes: {
          ...passage.attributes,
          unversionedRenderingUrl: audioUrlWithoutSignature(media),
        },
      }).catch((err: Error) => {
        dispatch(actions.doOrbitError(orbitErr(err, 'save rendering')) as any);
      });
    },
  });

  return async (audio: Blob) => {
    const ext = extensionFromAudioContentType(audio.type) ?? 'wav';
    await upload([
      new File([audio], `rendering-${crypto.randomUUID()}.${ext}`, {
        type: audio.type,
      }),
    ]);
  };
};
