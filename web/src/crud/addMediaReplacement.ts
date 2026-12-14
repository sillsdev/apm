import type Memory from '@orbit/memory';
import { RecordTransformBuilder } from '@orbit/records';
import type { UninitializedRecord } from '@orbit/records';

import {
  AddRecord,
  recordRef,
  ReplaceRelatedRecord,
  UpdateAttribute,
  UpdateRelatedRecord,
} from '../model/baseModel';
import type { PendingUploadRestore } from '../store/upload/pendingMediaUploads';
import { findRecord } from './tryFindRecord';

export type MediaReplacementRestore = Extract<
  PendingUploadRestore,
  { kind: 'replacement' }
>;

interface IProps {
  memory: Memory;
  user: string;
  /** Local id of the uploaded replacement audio. */
  mediaId: string;
  replacement: MediaReplacementRestore;
}

/** Puts the title, speaker and note on the audio. The upload doesn't send them. */
const audioDetails = (
  t: RecordTransformBuilder,
  mediaId: string,
  { title, name, note }: MediaReplacementRestore,
  user: string
) => {
  const media = recordRef('mediafile', mediaId);
  return [
    ...(title ? UpdateAttribute(t, media, 'topic', title, user) : []),
    ...(name ? UpdateAttribute(t, media, 'performedBy', name, user) : []),
    ...(note ? UpdateAttribute(t, media, 'note', note, user) : []),
  ];
};

/**
 * Adds the mediareplacement that links uploaded replacement audio to its
 * passage, and resolves its id. Runs after the upload, or after a
 * pending-upload Retry.
 */
export const addMediaReplacement = async ({
  memory,
  user,
  mediaId,
  replacement,
}: IProps) => {
  const { passageId, selectionStart, selectionEnd } = replacement;
  const rec: UninitializedRecord = {
    type: 'mediareplacement',
    attributes: { selectionStart, selectionEnd },
  };
  const t = new RecordTransformBuilder();
  const ops = AddRecord(t, rec, user, memory); // Gives rec its id.
  const row = recordRef('mediareplacement', rec.id);
  await memory.update([
    ...ops,
    ...ReplaceRelatedRecord(t, row, 'passage', 'passage', passageId),
    ...ReplaceRelatedRecord(
      t,
      row,
      'replacementMediafile',
      'mediafile',
      mediaId
    ),
    ...ReplaceRelatedRecord(
      t,
      row,
      'outputMediafile',
      'mediafile',
      replacement.outputMediafileId
    ),
    ...audioDetails(t, mediaId, replacement, user),
  ]);
  return rec.id as string;
};

/**
 * Points an existing mediareplacement at newly uploaded audio, and resolves
 * its id (undefined if the replacement is gone). Runs after the upload, or
 * after a pending-upload Retry.
 */
export const relinkMediaReplacement = async ({
  memory,
  user,
  mediaId,
  replacement,
}: IProps) => {
  const { replacementId } = replacement;
  // It may have been deleted before a Retry finished the upload.
  if (!replacementId || !findRecord(memory, 'mediareplacement', replacementId))
    return undefined;
  const t = new RecordTransformBuilder();
  await memory.update([
    ...UpdateRelatedRecord(
      t,
      recordRef('mediareplacement', replacementId),
      'replacementMediafile',
      'mediafile',
      mediaId,
      user
    ),
    ...audioDetails(t, mediaId, replacement, user),
  ]);
  return replacementId;
};
