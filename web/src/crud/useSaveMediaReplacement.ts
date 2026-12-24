import { RecordKeyMap } from '@orbit/records';
import { useDispatch } from 'react-redux';

import { useGlobal } from '../context/useGlobal';
import { Replacement } from '../model/replacement';
import * as actions from '../store';
import { orbitErr } from '../utils/infoMsg';
import { extensionFromAudioContentType } from '../utils/mimeTypes';
import {
  addMediaReplacement,
  MediaReplacementRestore,
} from './addMediaReplacement';
import { ArtifactTypeSlug } from './artifactTypeSlug';
import { remoteIdGuid } from './remoteId';
import { useArtifactType } from './useArtifactType';
import { useMediaUpload } from './useMediaUpload';

/**
 * Returns a method that uploads replacement audio, adds the replacement record
 * that links it, and resolves the new replacement's id (undefined if the save
 * failed). Await each save before starting the next one.
 */
export const useSaveReplacement = (passageId: string) => {
  const [memory] = useGlobal('memory');
  const [user] = useGlobal('user');
  const dispatch = useDispatch();
  const artifactId = useArtifactType().getTypeId(
    ArtifactTypeSlug.Replacement
  ) as string;
  // The save in progress. The upload callbacks below come from the same render
  // as the save method, so they see what it stores here.
  let saving: { restore: MediaReplacementRestore; id?: string } | undefined;

  const upload = useMediaUpload({
    // addMediaReplacement puts the title and speaker on the audio afterwards.
    fields: { artifactId, passageId },
    noBusy: true,
    skipImportExportWait: true,
    // Lets a Retry of a failed upload add the replacement record.
    pendingRestore: () => saving?.restore,
    afterUploadCb: async (uploadedId) => {
      if (!uploadedId || !saving) return; // The upload failed and has already said so.
      const current = saving;
      // Online this is the server id, so look up the local one.
      const mediaId =
        remoteIdGuid('mediafile', uploadedId, memory.keyMap as RecordKeyMap) ||
        uploadedId;
      current.id = await addMediaReplacement({
        memory,
        user,
        mediaId,
        replacement: current.restore,
      }).catch((err: Error) => {
        dispatch(
          actions.doOrbitError(orbitErr(err, 'save replacement')) as any
        );
        return undefined;
      });
    },
  });

  return async ({
    audio,
    selection,
    versionId,
    title,
    name,
    note,
  }: Omit<Replacement, 'id'>) => {
    if (!artifactId) throw new Error('no replacement type');

    const current: { restore: MediaReplacementRestore; id?: string } = {
      restore: {
        kind: 'replacement',
        passageId,
        title,
        name,
        note,
        selectionStart: selection.start,
        selectionEnd: selection.end,
        outputMediafileId: versionId ?? undefined,
      },
    };
    saving = current;
    const ext = extensionFromAudioContentType(audio.type) ?? 'wav';
    await upload(
      [
        new File([audio], `replacement-${crypto.randomUUID()}.${ext}`, {
          type: audio.type,
        }),
      ],
      true
    );
    return current.id;
  };
};
