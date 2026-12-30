import { useGlobal } from '../context/useGlobal';
import { Replacement } from '../model/replacement';
import { infoMsg } from '../utils/infoMsg';
import { logError, Severity } from '../utils/logErrorService';
import { toError } from '../utils/toError';
import { addMediaReplacement } from './addMediaReplacement';
import { unversionedReplacementRecords } from './unversionedReplacements';
import { useDeleteReplacement } from './useDeleteReplacement';
import { useDiscardUnversionedRendering } from './useDiscardUnversionedRendering';
import { useUploadReplacementAudio } from './useUploadReplacementAudio';

/** Media file ids of uploaded recordings, by replacement id. */
type Uploads = Map<string, string>;

/**
 * Returns the two steps that save a set of replacements as the passage's
 * unversioned ones. Uploading comes first because it's what can fail, and it
 * leaves the saved replacements alone.
 */
export const useSaveUnversionedReplacements = (passageId: string) => {
  const [memory] = useGlobal('memory');
  const [user] = useGlobal('user');
  const [errorReporter] = useGlobal('errorReporter');
  const uploadReplacementAudio = useUploadReplacementAudio(passageId);
  const discardUnversionedRendering = useDiscardUnversionedRendering();
  const deleteReplacement = useDeleteReplacement();

  /** Uploads the recordings of replacements that aren't saved yet. */
  const uploadRecordings = async (unsaved: Replacement[]): Promise<Uploads> => {
    const uploads: Uploads = new Map();
    try {
      // One at a time: each upload must finish before the next one starts.
      for (const r of unsaved)
        uploads.set(r.id, await uploadReplacementAudio(r.audio));
      return uploads;
    } catch (err) {
      logError(
        Severity.error,
        errorReporter,
        infoMsg(toError(err), 'upload replacement recordings failed')
      );
      throw err;
    }
  };

  /**
   * Makes `replacements` the passage's unversioned replacements, and resolves
   * them with their saved ids. Those not in `uploads` are saved already.
   */
  const saveUnversionedReplacements = async (
    replacements: Replacement[],
    uploads: Uploads
  ): Promise<Replacement[]> => {
    // First, so stopping partway can't leave it with replacements it wasn't made from.
    await discardUnversionedRendering(passageId);

    const keptIds = replacements
      .filter((r) => !uploads.has(r.id))
      .map((r) => r.id);
    for (const { id } of unversionedReplacementRecords(memory, passageId))
      if (!keptIds.includes(id)) await deleteReplacement(id);

    const saved: Replacement[] = [];
    for (const r of replacements) {
      const mediaId = uploads.get(r.id);
      if (!mediaId) {
        saved.push(r);
        continue;
      }
      const id = await addMediaReplacement({
        memory,
        user,
        mediaId,
        replacement: {
          kind: 'replacement',
          passageId,
          title: r.title,
          name: r.name,
          note: r.note,
          selectionStart: r.selection.start,
          selectionEnd: r.selection.end,
        },
      });
      saved.push({ ...r, id, versionId: null });
    }
    return saved;
  };

  return { uploadRecordings, saveUnversionedReplacements };
};
