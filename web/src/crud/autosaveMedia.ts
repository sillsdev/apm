import Memory from '@orbit/memory';
import { RecordTransformBuilder } from '@orbit/records';
import { MediaFile } from '../model';
import { UpdateAttribute } from '../model/baseModel';
import { getVernacularMediaRec } from './media';
import { PendingUploadMediaRecord } from '../store/upload/pendingMediaUploads';

export const AutosaveSuffix = '_autosave';

export const isAutosaveFileName = (name?: string | null) =>
  (name ?? '').includes(AutosaveSuffix);

export const isAutosaveMedia = (m?: MediaFile | null) =>
  isAutosaveFileName(m?.attributes?.originalFile);

export const isAutosavePending = (record: PendingUploadMediaRecord) =>
  isAutosaveFileName(record.originalFile);

/** Make the passage's latest version permanent when it is an autosave, by
 * dropping the autosave suffix from its name. */
export const promoteAutosave = async (
  memory: Memory,
  passageId: string,
  user: string
) => {
  const latest = getVernacularMediaRec(passageId, memory);
  if (!latest || !isAutosaveMedia(latest)) return;
  await memory.update((t: RecordTransformBuilder) =>
    UpdateAttribute(
      t,
      latest,
      'originalFile',
      latest.attributes.originalFile.replace(AutosaveSuffix, ''),
      user
    )
  );
};
