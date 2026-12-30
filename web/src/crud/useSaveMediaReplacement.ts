import { useDispatch } from 'react-redux';

import { useGlobal } from '../context/useGlobal';
import { Replacement } from '../model/replacement';
import * as actions from '../store';
import { orbitErr } from '../utils/infoMsg';
import {
  addMediaReplacement,
  MediaReplacementRestore,
} from './addMediaReplacement';
import { useUploadReplacementAudio } from './useUploadReplacementAudio';

/**
 * Returns a method that uploads replacement audio, adds the replacement record
 * that links it, and resolves the new replacement's id (undefined if the save
 * failed). Await each save before starting the next one.
 */
export const useSaveReplacement = (passageId: string) => {
  const [memory] = useGlobal('memory');
  const [user] = useGlobal('user');
  const dispatch = useDispatch();
  const uploadAudio = useUploadReplacementAudio(passageId);

  return async ({
    title,
    name,
    note,
    selection,
    versionId,
    audio,
  }: Omit<Replacement, 'id'>) => {
    const replacement: MediaReplacementRestore = {
      kind: 'replacement',
      passageId,
      title,
      name,
      note,
      selectionStart: selection.start,
      selectionEnd: selection.end,
      outputMediafileId: versionId ?? undefined,
    };
    let id: string | undefined;
    await uploadAudio(audio, {
      restore: replacement,
      onUploaded: async (mediaId) => {
        id = await addMediaReplacement({
          memory,
          user,
          mediaId,
          replacement,
        }).catch((err: Error) => {
          dispatch(
            actions.doOrbitError(orbitErr(err, 'save replacement')) as any
          );
          return undefined;
        });
      },
    });
    return id;
  };
};
