import Memory from '@orbit/memory';
import { RecordTransformBuilder } from '@orbit/records';
import { MediaFile } from '../model';
import { UpdateAttribute } from '../model/baseModel';
import { getAllMediaRecs, getVernacularMediaRec } from './media';
import { isLocalOnlyMediafile } from './localOnlyMedia';
import { VernacularTag } from './useArtifactType';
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

/** Remove the passage's autosaves that exist only on this device (web takes
 * still Upload Pending), other than `keep`: newer audio has been stored, so
 * they hold older audio. Removing the record discards its blob (Sources). */
export const removeWaitingAutosaves = async (
  memory: Memory,
  passageId: string,
  keep?: string
) => {
  const waiting = getAllMediaRecs(passageId, memory, VernacularTag).filter(
    (m) =>
      m.id !== keep && isAutosaveMedia(m) && isLocalOnlyMediafile(memory, m.id)
  );
  if (!waiting.length) return;
  await memory.update((t: RecordTransformBuilder) =>
    waiting.map((m) => t.removeRecord(m).toOperation())
  );
};
