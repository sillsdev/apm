import type { RecordKeyMap } from '@orbit/records';
import { UploadType } from '../../components/UploadType';
import { pendingKeptRowDeletes } from './keptCloudRows';
import {
  appendPendingMediaUpload,
  clearPendingUploads,
  findPendingUploadIdForIdentity,
  hasPendingUploadForPassage,
  loadPendingMediaUploads,
  dismissPendingMediaUpload,
  markPendingUploadAudioSent,
  pendingUploadOfflineFields,
  removeMatchingPendingUploads,
  removePendingMediaUpload,
  subscribePendingMediaUploads,
  type PendingUploadMediaRecord,
  updatePendingMediaUpload,
} from './pendingMediaUploads';

const STORAGE_KEY = 'pendingMediaUploadsV1';

const baseRecord = {
  planId: 'plan-1',
  versionNumber: 1,
  originalFile: 'audio.mp3',
  contentType: 'audio/mpeg',
  artifactTypeId: '',
  passageId: 'passage-1',
  userId: 'user-1',
  recordedbyUserId: 'user-1',
  sourceMediaId: '',
  sourceSegments: '{}',
} as PendingUploadMediaRecord;

describe('pendingMediaUploads', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('updatePendingMediaUpload merges fields and refreshes failedAt', () => {
    const created = appendPendingMediaUpload({
      localAbsolutePath: '/old/path.mp3',
      fileSize: 100,
      uploadType: UploadType.Media,
      record: baseRecord,
      id: 'pending-1',
      failedAt: '2020-01-01T00:00:00.000Z',
    });

    const updated = updatePendingMediaUpload('pending-1', {
      localAbsolutePath: '/new/path.mp3',
      fileSize: 200,
    });

    expect(updated).toBeDefined();
    expect(updated?.localAbsolutePath).toBe('/new/path.mp3');
    expect(updated?.fileSize).toBe(200);
    expect(updated?.failedAt).not.toBe(created.failedAt);

    const stored = loadPendingMediaUploads();
    expect(stored).toHaveLength(1);
    expect(stored[0].id).toBe('pending-1');
    expect(stored[0].localAbsolutePath).toBe('/new/path.mp3');
  });

  it('updatePendingMediaUpload returns undefined when id is missing', () => {
    expect(
      updatePendingMediaUpload('missing', { fileSize: 1 })
    ).toBeUndefined();
    expect(loadPendingMediaUploads()).toHaveLength(0);
  });

  it('appendPendingMediaUpload dedupes by path and metadata', () => {
    appendPendingMediaUpload({
      localAbsolutePath: '/same/file.mp3',
      fileSize: 100,
      uploadType: UploadType.Media,
      record: baseRecord,
    });
    appendPendingMediaUpload({
      localAbsolutePath: '/same/file.mp3',
      fileSize: 999,
      uploadType: UploadType.Media,
      record: baseRecord,
    });

    expect(loadPendingMediaUploads()).toHaveLength(1);
    expect(loadPendingMediaUploads()[0].fileSize).toBe(999);
  });

  it('appendPendingMediaUpload keeps distinct entries when path differs', () => {
    appendPendingMediaUpload({
      localAbsolutePath: '/a/file.mp3',
      fileSize: 100,
      uploadType: UploadType.Media,
      record: baseRecord,
    });
    appendPendingMediaUpload({
      localAbsolutePath: '/b/file.mp3',
      fileSize: 100,
      uploadType: UploadType.Media,
      record: baseRecord,
    });

    expect(loadPendingMediaUploads()).toHaveLength(2);
    expect(localStorage.getItem(STORAGE_KEY)).toBeTruthy();
  });

  it('subscribePendingMediaUploads notifies on change until unsubscribed', () => {
    const onChange = jest.fn();
    const unsubscribe = subscribePendingMediaUploads(onChange);

    const created = appendPendingMediaUpload({
      localAbsolutePath: '/a/file.mp3',
      fileSize: 100,
      uploadType: UploadType.Media,
      record: baseRecord,
    });
    expect(onChange).toHaveBeenCalledTimes(1);

    removePendingMediaUpload(created.id);
    expect(onChange).toHaveBeenCalledTimes(2);

    unsubscribe();
    appendPendingMediaUpload({
      localAbsolutePath: '/b/file.mp3',
      fileSize: 100,
      uploadType: UploadType.Media,
      record: baseRecord,
    });
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('removeMatchingPendingUploads removes same identity even when paths differ', () => {
    appendPendingMediaUpload({
      localAbsolutePath: '/a/file.mp3',
      fileSize: 100,
      uploadType: UploadType.Media,
      record: baseRecord,
    });
    appendPendingMediaUpload({
      localAbsolutePath: '/b/file.mp3',
      fileSize: 100,
      uploadType: UploadType.Media,
      record: baseRecord,
    });
    expect(loadPendingMediaUploads()).toHaveLength(2);

    const removed = removeMatchingPendingUploads({
      planId: 'plan-1',
      passageId: 'passage-1',
      artifactTypeId: '',
      originalFile: 'audio.mp3',
    });

    expect(removed).toBe(2);
    expect(loadPendingMediaUploads()).toHaveLength(0);
  });

  it('removeMatchingPendingUploads keeps rows with a different passage or file', () => {
    appendPendingMediaUpload({
      localAbsolutePath: '/a/file.mp3',
      fileSize: 100,
      uploadType: UploadType.Media,
      record: baseRecord,
    });
    appendPendingMediaUpload({
      localAbsolutePath: '/b/other.mp3',
      fileSize: 50,
      uploadType: UploadType.Media,
      record: {
        ...baseRecord,
        originalFile: 'other.mp3',
        passageId: 'passage-2',
      },
    });

    const removed = removeMatchingPendingUploads({
      planId: 'plan-1',
      passageId: 'passage-1',
      artifactTypeId: '',
      originalFile: 'audio.mp3',
    });

    expect(removed).toBe(1);
    const remaining = loadPendingMediaUploads();
    expect(remaining).toHaveLength(1);
    expect(remaining[0].record.originalFile).toBe('other.mp3');
  });

  it('preserves restore metadata on append and update', () => {
    const restore = {
      kind: 'title' as const,
      sectionId: 'sec-1',
    };
    const created = appendPendingMediaUpload({
      localAbsolutePath: '/title/file.mp3',
      fileSize: 100,
      uploadType: UploadType.Media,
      record: {
        ...baseRecord,
        artifactTypeId: 'title-type',
        passageId: '',
        originalFile: 'title.mp3',
      },
      restore,
    });
    expect(created.restore).toEqual(restore);
    expect(loadPendingMediaUploads()[0].restore).toEqual(restore);

    const updated = updatePendingMediaUpload(created.id, {
      restore: {
        kind: 'intellectualproperty',
        rightsHolder: 'Speaker',
        organizationId: 'org-1',
      },
    });
    expect(updated?.restore).toEqual({
      kind: 'intellectualproperty',
      rightsHolder: 'Speaker',
      organizationId: 'org-1',
    });
  });
});

describe('hasPendingUploadForPassage (TT-7366)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('returns false when the queue is empty', () => {
    expect(
      hasPendingUploadForPassage({
        planId: 'plan-1',
        passageId: 'passage-1',
        artifactTypeId: null,
      })
    ).toBe(false);
  });

  it('returns true when a vernacular pending row matches plan and passage', () => {
    appendPendingMediaUpload({
      localAbsolutePath: '/pending/file.mp3',
      fileSize: 100,
      uploadType: UploadType.Media,
      record: baseRecord,
    });

    expect(
      hasPendingUploadForPassage({
        planId: 'plan-1',
        passageId: 'passage-1',
        artifactTypeId: null,
      })
    ).toBe(true);
  });

  it('returns false for a different passage or plan', () => {
    appendPendingMediaUpload({
      localAbsolutePath: '/pending/file.mp3',
      fileSize: 100,
      uploadType: UploadType.Media,
      record: baseRecord,
    });

    expect(
      hasPendingUploadForPassage({
        planId: 'plan-1',
        passageId: 'passage-other',
        artifactTypeId: null,
      })
    ).toBe(false);
    expect(
      hasPendingUploadForPassage({
        planId: 'plan-other',
        passageId: 'passage-1',
        artifactTypeId: null,
      })
    ).toBe(false);
  });

  it('does not match a non-vernacular pending row when querying vernacular', () => {
    appendPendingMediaUpload({
      localAbsolutePath: '/pending/resource.mp3',
      fileSize: 100,
      uploadType: UploadType.Media,
      record: { ...baseRecord, artifactTypeId: 'artifact-resource' },
    });

    expect(
      hasPendingUploadForPassage({
        planId: 'plan-1',
        passageId: 'passage-1',
        artifactTypeId: null,
      })
    ).toBe(false);
  });

  it('treats empty string, null, and undefined artifactTypeId as vernacular', () => {
    appendPendingMediaUpload({
      localAbsolutePath: '/pending/file.mp3',
      fileSize: 100,
      uploadType: UploadType.Media,
      record: { ...baseRecord, artifactTypeId: '' },
    });

    expect(
      hasPendingUploadForPassage({
        planId: 'plan-1',
        passageId: 'passage-1',
        artifactTypeId: null,
      })
    ).toBe(true);
    expect(
      hasPendingUploadForPassage({
        planId: 'plan-1',
        passageId: 'passage-1',
        artifactTypeId: undefined,
      })
    ).toBe(true);
    expect(
      hasPendingUploadForPassage({
        planId: 'plan-1',
        passageId: 'passage-1',
        artifactTypeId: '',
      })
    ).toBe(true);
  });
});

describe('findPendingUploadIdForIdentity (TT-7365 PR #603 review)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('returns the matching row id when passageId is set', () => {
    const created = appendPendingMediaUpload({
      localAbsolutePath: '/pending/file.mp3',
      fileSize: 100,
      uploadType: UploadType.Media,
      record: baseRecord,
    });

    expect(
      findPendingUploadIdForIdentity({
        planId: baseRecord.planId,
        passageId: baseRecord.passageId,
        artifactTypeId: baseRecord.artifactTypeId,
        originalFile: baseRecord.originalFile,
      })
    ).toBe(created.id);
  });

  it('returns undefined when there is no passageId, even if plan/artifactType/file all match', () => {
    // Two distinct project-level resources (no passage) can legitimately
    // share planId, a blank passageId, the same shared "projectresource"
    // artifact type, and the same default recorded filename. Falling back
    // to identity here would silently merge unrelated uploads (Copilot
    // review on PR #603, actions.tsx line 296) — the same hazard
    // hasPendingUploadForPassage already guards against for TT-7366.
    appendPendingMediaUpload({
      localAbsolutePath: '/pending/resource-a.wav',
      fileSize: 100,
      uploadType: UploadType.Media,
      record: {
        ...baseRecord,
        passageId: '',
        artifactTypeId: 'project-resource-type',
        originalFile: 'recording.wav',
        topic: 'First resource',
      },
    });

    expect(
      findPendingUploadIdForIdentity({
        planId: baseRecord.planId,
        passageId: '',
        artifactTypeId: 'project-resource-type',
        originalFile: 'recording.wav',
      })
    ).toBeUndefined();
  });
});

describe('offline id (TT-7909)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  const row = (extra: Record<string, unknown> = {}) =>
    appendPendingMediaUpload({
      id: 'row-1',
      localAbsolutePath: '/media/a.mp3',
      fileSize: 100,
      uploadType: UploadType.Media,
      record: baseRecord,
      ...extra,
    });

  it('gives a new row an offline id that is stored with it', () => {
    const created = row();
    expect(created.offlineId).toEqual(expect.any(String));
    expect(loadPendingMediaUploads()[0].offlineId).toBe(created.offlineId);
  });

  it('a retry keeps the offline id and the finished-PUT note', () => {
    row({ offlineId: 'oid-1', audioSentTo: '42' });
    expect(pendingUploadOfflineFields('row-1', 100, true)).toEqual({
      offlineId: 'oid-1',
      audioSentTo: '42',
    });
  });

  it('a retry of a row from an older version gets a new offline id', () => {
    localStorage.setItem(
      'pendingMediaUploadsV1',
      JSON.stringify([{ id: 'row-1', fileSize: 100, record: baseRecord }])
    );
    expect(pendingUploadOfflineFields('row-1', 100, true).offlineId).toEqual(
      expect.any(String)
    );
  });

  it('a Save of the same size keeps the offline id but not the note', () => {
    row({ offlineId: 'oid-1', audioSentTo: '42' });
    expect(pendingUploadOfflineFields('row-1', 100, false)).toEqual({
      offlineId: 'oid-1',
      audioSentTo: undefined,
    });
  });

  it('a Save of a different recording gets a new offline id', () => {
    row({ offlineId: 'oid-1', audioSentTo: '42' });
    const fields = pendingUploadOfflineFields('row-1', 200, false);
    expect(fields.offlineId).not.toBe('oid-1');
    expect(fields.audioSentTo).toBeUndefined();
  });

  it('with no row, makes a new offline id', () => {
    expect(pendingUploadOfflineFields(undefined, 100, true).offlineId).toEqual(
      expect.any(String)
    );
  });

  it('notes the mediafile the audio was sent to', () => {
    row();
    markPendingUploadAudioSent('row-1', '42');
    expect(loadPendingMediaUploads()[0].audioSentTo).toBe('42');
  });

  it('ignores a note for a row that is gone', () => {
    markPendingUploadAudioSent('missing', '42');
    expect(loadPendingMediaUploads()).toEqual([]);
  });
});

describe('kept cloud row (TT-7907)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  const row = (extra: Record<string, unknown> = {}) =>
    appendPendingMediaUpload({
      id: 'row-1',
      localAbsolutePath: '/media/a.mp3',
      fileSize: 100,
      uploadType: UploadType.Media,
      record: baseRecord,
      ...extra,
    });

  it('Dismiss removes the row and queues its kept cloud row for delete', () => {
    row({ keptMediafileId: '42' });

    dismissPendingMediaUpload('row-1');

    expect(loadPendingMediaUploads()).toEqual([]);
    expect(pendingKeptRowDeletes()).toEqual(['42']);
  });

  it('Dismiss of a row with no kept cloud row queues nothing', () => {
    row();

    dismissPendingMediaUpload('row-1');

    expect(loadPendingMediaUploads()).toEqual([]);
    expect(pendingKeptRowDeletes()).toEqual([]);
  });

  it('a stale Dismiss of a row already gone queues nothing', () => {
    dismissPendingMediaUpload('row-1');
    expect(pendingKeptRowDeletes()).toEqual([]);
  });

  it('ignores a stored kept id that is not a server id', () => {
    row({ keptMediafileId: 'bogus' });

    dismissPendingMediaUpload('row-1');

    expect(pendingKeptRowDeletes()).toEqual([]);
  });

  it('a finished PUT clears the kept cloud row, so Dismiss deletes nothing', () => {
    row({ keptMediafileId: '42' });

    markPendingUploadAudioSent('row-1', '42');
    dismissPendingMediaUpload('row-1');

    expect(pendingKeptRowDeletes()).toEqual([]);
  });

  // Rows store server ids; with no mapping the local ids are used as they are.
  const noKeyMap = { idToKey: () => undefined } as unknown as RecordKeyMap;

  it('clearing a passage queues the kept cloud row of each take it drops', () => {
    row({ keptMediafileId: '42' });
    appendPendingMediaUpload({
      id: 'row-2',
      localAbsolutePath: '/media/b.mp3',
      fileSize: 100,
      uploadType: UploadType.Media,
      record: { ...baseRecord, originalFile: 'b.mp3' },
      keptMediafileId: '43',
    });
    appendPendingMediaUpload({
      id: 'other-passage',
      localAbsolutePath: '/media/c.mp3',
      fileSize: 100,
      uploadType: UploadType.Media,
      record: { ...baseRecord, passageId: 'passage-2' },
      keptMediafileId: '44',
    });

    clearPendingUploads(noKeyMap, 'plan-1', 'passage-1');

    expect(loadPendingMediaUploads().map((p) => p.id)).toEqual([
      'other-passage',
    ]);
    expect(pendingKeptRowDeletes()).toEqual(['42', '43']);
  });

  it('clearing a passage keeps the kept cloud row of a take the filter spares', () => {
    row({ keptMediafileId: '42' });

    clearPendingUploads(noKeyMap, 'plan-1', 'passage-1', () => false);

    expect(loadPendingMediaUploads()).toHaveLength(1);
    expect(pendingKeptRowDeletes()).toEqual([]);
  });

  it('clearing a passage spares the take whose audio went to a kept id', () => {
    // The take just stored: its row is still here until its upload finishes.
    row({ audioSentTo: '50' });
    appendPendingMediaUpload({
      id: 'older',
      localAbsolutePath: '/media/b.mp3',
      fileSize: 100,
      uploadType: UploadType.Media,
      record: { ...baseRecord, originalFile: 'b.mp3' },
    });

    clearPendingUploads(noKeyMap, 'plan-1', 'passage-1', undefined, {
      keep: ['50'],
    });

    expect(loadPendingMediaUploads().map((p) => p.id)).toEqual(['row-1']);
  });
});
