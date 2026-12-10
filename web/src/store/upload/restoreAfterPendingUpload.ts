import Memory from '@orbit/memory';
import {
  RecordKeyMap,
  RecordOperation,
  RecordTransformBuilder,
  UninitializedRecord,
} from '@orbit/records';
import { findRecords, findRecord } from '../../crud/tryFindRecord';
import { related } from '../../crud/related';
import { remoteIdGuid } from '../../crud/remoteId';
import { resolveMediafileIdForServer } from '../../crud/localOnlyMedia';
import {
  AddRecord,
  recordRef,
  ReplaceRelatedRecord,
  UpdateRelatedRecord,
  UpdateLastModifiedBy,
  UpdateRecord,
} from '../../model/baseModel';
import {
  CommentD,
  IntellectualProperty,
  MediaFileD,
  OrgKeytermTarget,
  OrgKeytermTargetD,
  SectionD,
  SectionResource,
} from '../../model';
import type { PendingUploadRestore } from './pendingMediaUploads';

export interface RestoreAfterPendingUploadArgs {
  mediaId: string;
  restore: PendingUploadRestore;
  memory: Memory;
  user: string;
}

/**
 * Recreate Orbit secondary links that UI `afterUploadCb` normally creates
 * after a successful media upload. Used by pending-upload Retry (TT-7363).
 *
 * A fallback: each restore makes sure its link exists and creates it only
 * when it is missing. TT-7904: on web, `afterUploadCb` also runs for a take
 * saved on the device, and the record it creates waits on the take as a held
 * change, which the drain replays before this runs; a second create would
 * link the take twice.
 */
export async function restoreAfterPendingUpload({
  mediaId,
  restore,
  memory,
  user,
}: RestoreAfterPendingUploadArgs): Promise<void> {
  const localMediaId =
    (memory?.keyMap
      ? remoteIdGuid('mediafile', mediaId, memory.keyMap as RecordKeyMap)
      : undefined) ?? mediaId;

  switch (restore.kind) {
    case 'intellectualproperty':
      await restoreIntellectualProperty({
        mediaId: localMediaId,
        restore,
        memory,
        user,
      });
      return;
    case 'comment':
      await restoreComment({
        mediaId: localMediaId,
        restore,
        memory,
        user,
      });
      return;
    case 'title':
      await restoreTitle({
        mediaId: localMediaId,
        restore,
        memory,
        user,
      });
      return;
    case 'sectionresource':
      await restoreSectionResource({
        mediaId: localMediaId,
        restore,
        memory,
        user,
      });
      return;
    case 'sourceMedia':
      await restoreSourceMedia({
        mediaId: localMediaId,
        restore,
        memory,
        user,
      });
      return;
    case 'orgkeytermtarget':
      await restoreOrgKeytermTarget({
        mediaId: localMediaId,
        restore,
        memory,
        user,
      });
      return;
    default:
      return;
  }
}

/**
 * True when a `type` record already has every link in `links` (relationship
 * name to record id; an undefined id matches anything).
 */
const hasRecordLinking = (
  memory: Memory,
  type: string,
  links: Record<string, string | undefined>
): boolean =>
  findRecords(memory, type).some((rec) =>
    Object.entries(links).every(
      ([rel, id]) => id === undefined || related(rec, rel as never) === id
    )
  );

async function restoreIntellectualProperty({
  mediaId,
  restore,
  memory,
  user,
}: {
  mediaId: string;
  restore: Extract<PendingUploadRestore, { kind: 'intellectualproperty' }>;
  memory: Memory;
  user: string;
}): Promise<void> {
  if (
    hasRecordLinking(memory, 'intellectualproperty', {
      releaseMediafile: mediaId,
    })
  )
    return;
  if (restore.transcription) {
    const mediaRec = findRecord(memory, 'mediafile', mediaId) as
      MediaFileD | undefined;
    if (mediaRec) {
      await memory.update((t) =>
        UpdateRecord(
          t,
          {
            ...mediaRec,
            attributes: {
              ...mediaRec.attributes,
              transcription: restore.transcription,
            },
          } as MediaFileD,
          user
        )
      );
    }
  }

  const ip = {
    type: 'intellectualproperty',
    attributes: {
      rightsHolder: restore.rightsHolder,
      notes: restore.notes ?? '{}',
    },
  } as IntellectualProperty & UninitializedRecord;
  await memory.update((t) => {
    const added = AddRecord(t, ip, user, memory);
    const ipIdentity = recordRef('intellectualproperty', ip.id);
    return [
      ...added,
      ...ReplaceRelatedRecord(
        t,
        ipIdentity,
        'releaseMediafile',
        'mediafile',
        mediaId
      ),
      ...ReplaceRelatedRecord(
        t,
        ipIdentity,
        'organization',
        'organization',
        restore.organizationId
      ),
    ];
  });
}

async function restoreComment({
  mediaId,
  restore,
  memory,
  user,
}: {
  mediaId: string;
  restore: Extract<PendingUploadRestore, { kind: 'comment' }>;
  memory: Memory;
  user: string;
}): Promise<void> {
  const mediafile = findRecord(memory, 'mediafile', mediaId) as
    MediaFileD | undefined;
  if (!mediafile?.id) return;

  const t = new RecordTransformBuilder();
  const ops: RecordOperation[] = [];
  let commentRec: CommentD;

  if (
    !restore.commentId &&
    hasRecordLinking(memory, 'comment', {
      mediafile: mediafile.id,
      discussion: restore.discussionId,
    })
  )
    return;

  const visible = restore.visible ?? '{}';

  if (restore.commentId) {
    commentRec = findRecord(memory, 'comment', restore.commentId) as CommentD;
    if (!commentRec) return;
    commentRec = {
      ...commentRec,
      attributes: {
        ...commentRec.attributes,
        commentText: restore.text,
        visible,
      },
    };
    ops.push(...UpdateRecord(t, commentRec, user));
  } else {
    commentRec = {
      type: 'comment',
      attributes: {
        commentText: restore.text,
        visible,
      },
    } as CommentD;
    ops.push(
      ...AddRecord(t, commentRec, user, memory),
      ...ReplaceRelatedRecord(
        t,
        commentRec,
        'discussion',
        'discussion',
        restore.discussionId
      ),
      ...ReplaceRelatedRecord(t, commentRec, 'creatorUser', 'user', user)
    );
  }

  ops.push(
    ...UpdateRelatedRecord(
      t,
      commentRec,
      'mediafile',
      'mediafile',
      mediafile.id,
      user
    ),
    ...UpdateLastModifiedBy(
      t,
      { type: 'discussion', id: restore.discussionId },
      user
    )
  );

  await memory.update(ops);
}

async function restoreTitle({
  mediaId,
  restore,
  memory,
  user,
}: {
  mediaId: string;
  restore: Extract<PendingUploadRestore, { kind: 'title' }>;
  memory: Memory;
  user: string;
}): Promise<void> {
  const secRec = findRecord(memory, 'section', restore.sectionId) as
    SectionD | undefined;
  if (!secRec) return;
  if (related(secRec, 'titleMediafile') === mediaId) return;

  const t = new RecordTransformBuilder();
  await memory.update(
    UpdateRelatedRecord(t, secRec, 'titleMediafile', 'mediafile', mediaId, user)
  );
}

async function restoreSectionResource({
  mediaId,
  restore,
  memory,
  user,
}: {
  mediaId: string;
  restore: Extract<PendingUploadRestore, { kind: 'sectionresource' }>;
  memory: Memory;
  user: string;
}): Promise<void> {
  if (
    hasRecordLinking(memory, 'sectionresource', {
      mediafile: mediaId,
      section: restore.sectionId,
      orgWorkflowStep: restore.orgWorkflowStepId,
      passage: restore.passageId,
    })
  )
    return;
  const mediaRecId = recordRef('mediafile', mediaId);
  const mediaRec = findRecord(memory, 'mediafile', mediaId) as
    MediaFileD | undefined;

  // Pending meta freezes sequence at stage time; successful siblings or later
  // adds may already occupy it (batch compact / delayed retry). Prefer the
  // captured value when free; otherwise take max+1 for this section.
  const existingForSection = findRecords(memory, 'sectionresource').filter(
    (r) => related(r, 'section') === restore.sectionId
  );
  const usedSeqs = existingForSection.map(
    (r) => r.attributes?.sequenceNum ?? 0
  );
  const sequenceNum = usedSeqs.includes(restore.sequenceNum)
    ? Math.max(...usedSeqs, 0) + 1
    : restore.sequenceNum;

  const secRes = {
    type: 'sectionresource',
    attributes: {
      sequenceNum,
      description: restore.description ?? '',
    },
  } as SectionResource & UninitializedRecord;

  // One Orbit transform: media metadata + sectionresource + links succeed or
  // fail together (deterministic optimistic updates — TT-7363 / PR #565).
  const t = new RecordTransformBuilder();
  const ops: RecordOperation[] = [];

  if (restore.topic && mediaRec) {
    ops.push(
      ...UpdateRecord(
        t,
        {
          ...mediaRec,
          attributes: { ...mediaRec.attributes, topic: restore.topic },
        } as MediaFileD,
        user
      )
    );
  }
  if (restore.artifactCategoryId) {
    ops.push(
      ...ReplaceRelatedRecord(
        t,
        mediaRecId,
        'artifactCategory',
        'artifactcategory',
        restore.artifactCategoryId
      )
    );
  }
  if (restore.passageId) {
    ops.push(
      ...ReplaceRelatedRecord(
        t,
        mediaRecId,
        'passage',
        'passage',
        restore.passageId
      )
    );
  }

  ops.push(...AddRecord(t, secRes, user, memory));
  const secResIdentity = recordRef('sectionresource', secRes.id);
  ops.push(
    ...ReplaceRelatedRecord(
      t,
      secResIdentity,
      'section',
      'section',
      restore.sectionId
    ),
    ...ReplaceRelatedRecord(
      t,
      secResIdentity,
      'mediafile',
      'mediafile',
      mediaId
    ),
    ...ReplaceRelatedRecord(
      t,
      secResIdentity,
      'orgWorkflowStep',
      'orgworkflowstep',
      restore.orgWorkflowStepId
    )
  );
  if (restore.passageId) {
    ops.push(
      ...ReplaceRelatedRecord(
        t,
        secResIdentity,
        'passage',
        'passage',
        restore.passageId
      )
    );
  }
  await memory.update(ops);
}

async function restoreSourceMedia({
  mediaId,
  restore,
  memory,
  user,
}: {
  mediaId: string;
  restore: Extract<PendingUploadRestore, { kind: 'sourceMedia' }>;
  memory: Memory;
  user: string;
}): Promise<void> {
  const mediaRec = findRecord(memory, 'mediafile', mediaId) as
    MediaFileD | undefined;
  if (!mediaRec) return;

  // The source may be a take recorded offline too (e.g. the Careful Speech
  // take an LWC translation was recorded against): then sourceMediaId is its
  // Upload Pending key, whose local copy is gone once its server row is
  // pulled. Link only to a record the server knows, or the PATCH names the
  // source without an id (422). The upload's POST already carried the
  // source, so when it can't be resolved here there is nothing to restore.
  const keyMap = memory?.keyMap as RecordKeyMap | undefined;
  const sourceId = resolveMediafileIdForServer(memory, restore.sourceMediaId);
  if (!sourceId) return; // still only on this device
  const localSourceId = /^\d+$/.test(sourceId)
    ? keyMap
      ? remoteIdGuid('mediafile', sourceId, keyMap)
      : undefined
    : sourceId;
  if (
    !localSourceId ||
    !findRecord(memory, 'mediafile', localSourceId) ||
    related(mediaRec, 'sourceMedia') === localSourceId
  )
    return;

  const t = new RecordTransformBuilder();
  await memory.update(
    UpdateRelatedRecord(
      t,
      mediaRec,
      'sourceMedia',
      'mediafile',
      localSourceId,
      user
    )
  );
}

/**
 * Mirrors useKeyTermSave create path: orgkeytermtarget + organization + mediafile.
 */
async function restoreOrgKeytermTarget({
  mediaId,
  restore,
  memory,
  user,
}: {
  mediaId: string;
  restore: Extract<PendingUploadRestore, { kind: 'orgkeytermtarget' }>;
  memory: Memory;
  user: string;
}): Promise<void> {
  const mediafile = findRecord(memory, 'mediafile', mediaId) as
    MediaFileD | undefined;
  if (!mediafile?.id) return;
  if (hasRecordLinking(memory, 'orgkeytermtarget', { mediafile: mediafile.id }))
    return;

  const t = new RecordTransformBuilder();
  const termTargetRec = {
    type: 'orgkeytermtarget',
    attributes: {
      term: restore.term,
      termIndex: restore.termIndex,
      target: restore.target,
    },
  } as OrgKeytermTarget & UninitializedRecord;

  const ops: RecordOperation[] = [
    ...AddRecord(t, termTargetRec, user, memory),
    ...ReplaceRelatedRecord(
      t,
      recordRef('orgkeytermtarget', termTargetRec.id),
      'organization',
      'organization',
      restore.organizationId
    ),
    ...UpdateRelatedRecord(
      t,
      termTargetRec as OrgKeytermTargetD,
      'mediafile',
      'mediafile',
      mediafile.id,
      user
    ),
  ];

  await memory.update(ops);
}
