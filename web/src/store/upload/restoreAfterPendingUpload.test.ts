import { describe, expect, it, beforeEach } from '@jest/globals';
import { RecordKeyMap, RecordSchema } from '@orbit/records';
import MemorySource from '@orbit/memory';
import { related } from '../../crud/related';
import type { CommentD } from '../../model/comment';
import type { MediaFileD } from '../../model';

import type { SectionD } from '../../model/section';
import { restoreAfterPendingUpload } from './restoreAfterPendingUpload';
import type { PendingUploadRestore } from './pendingMediaUploads';
import { findRecords } from '../../crud/tryFindRecord';

const schema = new RecordSchema({
  models: {
    user: {
      attributes: {},
      relationships: {
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    organization: {
      attributes: {},
      relationships: {
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    mediafile: {
      attributes: {
        transcription: { type: 'string' },
        dateUpdated: { type: 'string' },
        offlineId: { type: 'string' },
        audioUrl: { type: 'string' },
      },
      relationships: {
        artifactCategory: { kind: 'hasOne', type: 'artifactcategory' },
        passage: { kind: 'hasOne', type: 'passage' },
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
        sourceMedia: { kind: 'hasOne', type: 'mediafile' },
      },
    },
    artifactcategory: { attributes: {}, relationships: {} },
    passage: { attributes: {}, relationships: {} },
    orgworkflowstep: { attributes: {}, relationships: {} },
    sectionresource: {
      attributes: {
        sequenceNum: { type: 'number' },
        description: { type: 'string' },
        dateCreated: { type: 'string' },
        dateUpdated: { type: 'string' },
      },
      relationships: {
        section: { kind: 'hasOne', type: 'section' },
        mediafile: { kind: 'hasOne', type: 'mediafile' },
        orgWorkflowStep: { kind: 'hasOne', type: 'orgworkflowstep' },
        passage: { kind: 'hasOne', type: 'passage' },
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    intellectualproperty: {
      attributes: {
        rightsHolder: { type: 'string' },
        notes: { type: 'string' },
        dateCreated: { type: 'string' },
        dateUpdated: { type: 'string' },
      },
      relationships: {
        organization: { kind: 'hasOne', type: 'organization' },
        releaseMediafile: { kind: 'hasOne', type: 'mediafile' },
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    discussion: {
      attributes: {
        dateUpdated: { type: 'string' },
      },
      relationships: {
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    comment: {
      attributes: {
        commentText: { type: 'string' },
        visible: { type: 'string' },
        dateCreated: { type: 'string' },
        dateUpdated: { type: 'string' },
      },
      relationships: {
        discussion: { kind: 'hasOne', type: 'discussion' },
        mediafile: { kind: 'hasOne', type: 'mediafile' },
        creatorUser: { kind: 'hasOne', type: 'user' },
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    section: {
      attributes: {
        name: { type: 'string' },
        dateUpdated: { type: 'string' },
      },
      relationships: {
        titleMediafile: { kind: 'hasOne', type: 'mediafile' },
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
  },
});

describe('restoreAfterPendingUpload (TT-7363)', () => {
  let memory: MemorySource;
  const user = 'user-1';

  beforeEach(async () => {
    memory = new MemorySource({ schema });
    await memory.update((t) => [
      t.addRecord({ type: 'user', id: user, attributes: {} }),
      t.addRecord({
        type: 'organization',
        id: 'org-1',
        attributes: {},
      }),
      t.addRecord({
        type: 'mediafile',
        id: 'media-1',
        attributes: { transcription: '' },
      }),
      t.addRecord({
        type: 'discussion',
        id: 'disc-1',
        attributes: {},
      }),
      t.addRecord({
        type: 'section',
        id: 'sec-1',
        attributes: { name: 'Section 1' },
        relationships: {
          titleMediafile: { data: null },
        },
      }),
    ]);
  });

  it('creates intellectualproperty linked to the mediafile and org', async () => {
    const restore: PendingUploadRestore = {
      kind: 'intellectualproperty',
      rightsHolder: 'Speaker info test',
      organizationId: 'org-1',
      notes: '{"fullName":"Speaker info test"}',
    };

    await restoreAfterPendingUpload({
      mediaId: 'media-1',
      restore,
      memory,
      user,
    });

    // Orbit's query result does not overlap IntellectualPropertyD.
    const ips = findRecords(memory, 'intellectualproperty');
    expect(ips).toHaveLength(1);
    expect(ips[0].attributes.rightsHolder).toBe('Speaker info test');
    expect(related(ips[0], 'releaseMediafile')).toBe('media-1');
    expect(related(ips[0], 'organization')).toBe('org-1');
  });

  it('creates a comment under the discussion and links mediafile', async () => {
    const restore: PendingUploadRestore = {
      kind: 'comment',
      discussionId: 'disc-1',
      text: 'audio comment note',
      visible: JSON.stringify({
        consultantInTraining: true,
        mentor: true,
        approved: false,
        author: 'user-1',
      }),
    };

    await restoreAfterPendingUpload({
      mediaId: 'media-1',
      restore,
      memory,
      user,
    });

    const comments = findRecords(memory, 'comment');
    expect(comments).toHaveLength(1);
    expect(comments[0].attributes.commentText).toBe('audio comment note');
    expect(comments[0].attributes.visible).toBe(restore.visible);
    expect(related(comments[0], 'discussion')).toBe('disc-1');
    expect(related(comments[0], 'mediafile')).toBe('media-1');
  });

  it.each([
    [
      'intellectualproperty',
      {
        kind: 'intellectualproperty',
        rightsHolder: 'Speaker',
        organizationId: 'org-1',
      },
    ],
    [
      'comment',
      { kind: 'comment', discussionId: 'disc-1', text: 'audio comment' },
    ],
  ] as const)(
    'adds no second %s when one already links the media (TT-7904)',
    async (type, restore) => {
      // The first is what the replayed held create made; the drain then
      // runs the restore as a fallback.
      const args = {
        mediaId: 'media-1',
        restore: restore as PendingUploadRestore,
        memory,
        user,
      };
      await restoreAfterPendingUpload(args);
      await restoreAfterPendingUpload(args);

      expect(findRecords(memory, type)).toHaveLength(1);
    }
  );

  it('updates an existing comment and links mediafile', async () => {
    await memory.update((t) =>
      t.addRecord({
        type: 'comment',
        id: 'cmt-1',
        attributes: { commentText: 'old', visible: '{}' },
        relationships: {
          discussion: { data: { type: 'discussion', id: 'disc-1' } },
          mediafile: { data: null },
        },
      })
    );

    const restore: PendingUploadRestore = {
      kind: 'comment',
      discussionId: 'disc-1',
      commentId: 'cmt-1',
      text: 'updated text',
      visible: JSON.stringify({
        consultantInTraining: true,
        mentor: true,
        approved: true,
        author: 'user-1',
      }),
    };

    await restoreAfterPendingUpload({
      mediaId: 'media-1',
      restore,
      memory,
      user,
    });

    const comment = memory.cache.getRecordSync({
      type: 'comment',
      id: 'cmt-1',
    }) as unknown as CommentD;
    expect(comment.attributes.commentText).toBe('updated text');
    expect(comment.attributes.visible).toBe(restore.visible);
    expect(related(comment, 'mediafile')).toBe('media-1');
  });

  it('sets section.titleMediafile to the restored media id', async () => {
    const restore: PendingUploadRestore = {
      kind: 'title',
      sectionId: 'sec-1',
    };

    await restoreAfterPendingUpload({
      mediaId: 'media-1',
      restore,
      memory,
      user,
    });

    // getRecordSync is untyped. This row is the section.
    const section = memory.cache.getRecordSync({
      type: 'section',
      id: 'sec-1',
    }) as SectionD;
    expect(related(section, 'titleMediafile')).toBe('media-1');
  });

  const sectionResourceRestore: PendingUploadRestore = {
    kind: 'sectionresource',
    sectionId: 'sec-1',
    description: 'Resource',
    sequenceNum: 1,
    orgWorkflowStepId: 'ows-1',
    passageId: 'psg-1',
    artifactCategoryId: 'cat-1',
  };

  it('creates a sectionresource and links the mediafile', async () => {
    await restoreAfterPendingUpload({
      mediaId: 'media-1',
      restore: sectionResourceRestore,
      memory,
      user,
    });

    const [secRes] = findRecords(memory, 'sectionresource');
    expect(related(secRes, 'section')).toBe('sec-1');
    expect(related(secRes, 'mediafile')).toBe('media-1');
    expect(related(secRes, 'orgWorkflowStep')).toBe('ows-1');
    expect(related(secRes, 'passage')).toBe('psg-1');
    const [media] = findRecords(memory, 'mediafile');
    expect(related(media, 'artifactCategory')).toBe('cat-1');
    expect(related(media, 'passage')).toBe('psg-1');
  });

  it('links the mediafile by id when it is not in memory', async () => {
    await restoreAfterPendingUpload({
      mediaId: 'media-2',
      restore: sectionResourceRestore,
      memory,
      user,
    });

    const media = findRecords(memory, 'mediafile').find(
      (m) => m.id === 'media-2'
    );
    expect(media && related(media, 'artifactCategory')).toBe('cat-1');
    expect(media && related(media, 'passage')).toBe('psg-1');
  });
});

describe('restoreAfterPendingUpload sourceMedia', () => {
  const user = 'user-1';
  const takeKey = 'upload-pending-careful-1';
  let memory: MemorySource;
  let keyMap: RecordKeyMap;

  const updates: unknown[] = [];

  beforeEach(async () => {
    keyMap = new RecordKeyMap();
    memory = new MemorySource({ schema, keyMap });
    updates.length = 0;
    memory.on('update', (t: unknown) => {
      updates.push(t);
    });
    // The Careful Speech take recorded offline is on the server now: its
    // local copy (id = Upload Pending key) is gone, and the pulled row
    // carries the key as offlineId.
    keyMap.pushRecord({
      type: 'mediafile',
      id: 'careful-local',
      keys: { remoteId: '49169' },
    });
    keyMap.pushRecord({
      type: 'mediafile',
      id: 'lwc-local',
      keys: { remoteId: '49170' },
    });
    await memory.sync((t) => [
      t.addRecord({ type: 'user', id: user, attributes: {} }),
      t.addRecord({
        type: 'mediafile',
        id: 'careful-local',
        attributes: { offlineId: takeKey },
      }),
      t.addRecord({
        type: 'mediafile',
        id: 'lwc-local',
        attributes: {},
        relationships: { sourceMedia: { data: null } },
      }),
    ]);
  });

  const lwcSource = () =>
    related(
      memory.cache.getRecordSync({
        type: 'mediafile',
        id: 'lwc-local',
      }) as MediaFileD,
      'sourceMedia'
    );

  it('links to the server row of a source take recorded offline', async () => {
    await restoreAfterPendingUpload({
      mediaId: 'lwc-local',
      restore: { kind: 'sourceMedia', sourceMediaId: takeKey },
      memory,
      user,
    });
    expect(lwcSource()).toBe('careful-local');
  });

  it('links by server id', async () => {
    await restoreAfterPendingUpload({
      mediaId: 'lwc-local',
      restore: { kind: 'sourceMedia', sourceMediaId: '49169' },
      memory,
      user,
    });
    expect(lwcSource()).toBe('careful-local');
  });

  it('sends nothing when the source has no server row', async () => {
    await restoreAfterPendingUpload({
      mediaId: 'lwc-local',
      restore: { kind: 'sourceMedia', sourceMediaId: 'gone-key' },
      memory,
      user,
    });
    expect(updates).toHaveLength(0);
    expect(lwcSource()).toBeFalsy();
  });

  it('sends nothing when the link is already there', async () => {
    await memory.sync((t) => [
      t.replaceRelatedRecord(
        { type: 'mediafile', id: 'lwc-local' },
        'sourceMedia',
        { type: 'mediafile', id: 'careful-local' }
      ),
    ]);
    await restoreAfterPendingUpload({
      mediaId: 'lwc-local',
      restore: { kind: 'sourceMedia', sourceMediaId: takeKey },
      memory,
      user,
    });
    expect(updates).toHaveLength(0);
  });
});
