import { RecordKeyMap, RecordTransformBuilder } from '@orbit/records';
import { useDispatch } from 'react-redux';

import { useGlobal } from '../context/useGlobal';
import { ReplaceRelatedRecord, UpdateRecord } from '../model/baseModel';
import { Replacement } from '../model/replacement';
import * as actions from '../store';
import { orbitErr } from '../utils/infoMsg';
import { extensionFromAudioContentType } from '../utils/mimeTypes';
import { toError } from '../utils/toError';
import {
  MediaReplacementRestore,
  relinkMediaReplacement,
} from './addMediaReplacement';
import { ArtifactTypeSlug } from './artifactTypeSlug';
import { related } from './related';
import { remoteIdGuid } from './remoteId';
import { findRecord } from './tryFindRecord';
import { useArtifactType } from './useArtifactType';
import { useMediaUpload } from './useMediaUpload';

/** The fields to change. Leave one out to keep its current value. */
export interface IReplacementChanges {
  title?: string;
  name?: string;
  note?: string;
  selectionStart?: number;
  selectionEnd?: number;
  /** The version the replacement belongs to. null makes it unversioned. */
  outputMediafileId?: string | null;
  /** New audio. It uploads as a new file, and the replacement links to that. */
  audio?: Replacement['audio'];
}

/**
 * Updates a replacement, and the title, speaker and note on its audio. Await
 * each update before starting the next one.
 */
export const useUpdateReplacement = (passageId: string) => {
  const [memory] = useGlobal('memory');
  const [user] = useGlobal('user');
  const dispatch = useDispatch();
  const artifactId = useArtifactType().getTypeId(
    ArtifactTypeSlug.Replacement
  ) as string;
  // What to link once the audio uploads. The upload callbacks below come from
  // the same render as the update method, so they see what it stores here.
  let relink: MediaReplacementRestore | undefined;

  const upload = useMediaUpload({
    fields: { artifactId, passageId },
    // Lets a Retry of a failed upload link the audio to the replacement.
    pendingRestore: () => relink,
    afterUploadCb: async (uploadedId) => {
      const replacement = relink;
      // Nothing uploaded: the upload has already said why.
      if (!uploadedId || !replacement) return;
      // Online this is the server id, so look up the local one.
      const mediaId =
        remoteIdGuid('mediafile', uploadedId, memory.keyMap as RecordKeyMap) ||
        uploadedId;
      try {
        await relinkMediaReplacement({ memory, user, mediaId, replacement });
      } catch (err) {
        dispatch(
          actions.doOrbitError(
            orbitErr(toError(err), 'update replacement audio')
          ) as any
        );
      }
    },
  });

  /** Uploads the audio, then points the replacement at it. */
  const uploadAudio = async (
    audio: Blob,
    replacement: MediaReplacementRestore
  ) => {
    relink = replacement;
    const ext = extensionFromAudioContentType(audio.type) ?? 'wav';
    const fileName = `replacement-${crypto.randomUUID()}.${ext}`;
    await upload([new File([audio], fileName, { type: audio.type })]);
  };

  return async (id: string, changes: IReplacementChanges) => {
    const { title, name, note, selectionStart, selectionEnd } = changes;
    const { outputMediafileId, audio } = changes;
    if (audio && !artifactId) throw new Error('no replacement type');
    const rec = findRecord(memory, 'mediareplacement', id);
    if (!rec) return;
    const media = findRecord(
      memory,
      'mediafile',
      related(rec, 'replacementMediafile')
    );

    const t = new RecordTransformBuilder();
    const replacementAttributes = {
      ...rec.attributes,
      selectionStart: selectionStart ?? rec.attributes.selectionStart,
      selectionEnd: selectionEnd ?? rec.attributes.selectionEnd,
    };
    const ops = UpdateRecord(
      t,
      { ...rec, attributes: replacementAttributes },
      user
    );
    if (outputMediafileId !== undefined) {
      ops.push(
        ...ReplaceRelatedRecord(
          t,
          rec,
          'outputMediafile',
          'mediafile',
          outputMediafileId
        )
      );
    }
    // New audio gets the title, speaker and note once it uploads.
    if (media && !audio) {
      const audioAttributes = {
        ...media.attributes,
        topic: title ?? media.attributes.topic,
        performedBy: name ?? media.attributes.performedBy,
        note: note ?? media.attributes.note,
      };
      ops.push(
        ...UpdateRecord(t, { ...media, attributes: audioAttributes }, user)
      );
    }
    await memory.update(ops);

    if (audio) {
      await uploadAudio(audio, {
        kind: 'replacement',
        passageId,
        replacementId: id,
        title: title ?? media?.attributes.topic,
        name: name ?? media?.attributes.performedBy ?? undefined,
        note: note ?? media?.attributes.note ?? undefined,
      });
    }
  };
};
