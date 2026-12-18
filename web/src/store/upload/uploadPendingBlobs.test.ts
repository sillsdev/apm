/**
 * @jest-environment node
 */
// Node environment: fake-indexeddb structured-clones values, and Node's native
// Blob survives that clone where jsdom's Blob does not.
import 'fake-indexeddb/auto';

jest.mock('../../auth/bugsnagClient', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../utils/logErrorService', () => ({
  logError: jest.fn(),
  Severity: { info: 0, error: 1, retry: 2 },
}));
const mockQueueKeptRowDelete = jest.fn();
jest.mock('./keptCloudRows', () => ({
  ...jest.requireActual<typeof import('./keptCloudRows')>('./keptCloudRows'),
  queueKeptRowDelete: (id: string) => mockQueueKeptRowDelete(id),
}));
// pendingMediaUploads pulls evictMediaCache → dataPath → window; keep node env.
jest.mock('../../utils/evictMediaCache', () => ({
  evictMediaCache: jest.fn(),
}));

import { UploadType } from '../../components/UploadType';
import {
  LOCAL_MEDIA_DB_NAME,
  closeLocalMediaDb,
  getLocalMediaBlob,
  listLocalMediaBlobsByProject,
  putLocalMediaBlob,
} from '../../utils/localMediaBlobStore';
import { logError } from '../../utils/logErrorService';
import type { PendingUploadMediaRecord } from './pendingMediaUploads';
import {
  claimUploadPending,
  whenUploadPendingIdle,
  markUploadPendingAudioSent,
  clearUploadPendingForPassage,
  discardUploadPendingBlob,
  discardUploadPendingForProject,
  findUploadPendingKeyForIdentity,
  hasUploadPendingForPassage,
  isUploadPendingInFlight,
  isUploadPendingRequest,
  listUploadPendingEntriesForProjects,
  listUploadPendingEntries,
  recordUploadPendingFailure,
  releaseUploadPending,
  saveUploadPendingBlob,
  settleUploadPending,
  settleUploadPendingFromItf,
  subscribeUploadPendingBlobs,
  uploadPendingBlobCountForProjects,
  type UploadPendingRequest,
} from './uploadPendingBlobs';
import {
  holdUploadPendingOps,
  uploadPendingHeldOps,
} from './uploadPendingHeldOps';

const record = (
  over: Partial<PendingUploadMediaRecord> = {}
): PendingUploadMediaRecord =>
  ({
    planId: 'plan1',
    passageId: 'pass1',
    artifactTypeId: '',
    originalFile: 'take.webm',
    contentType: 'audio/webm',
    versionNumber: 1,
    userId: 'u1',
    ...over,
  }) as PendingUploadMediaRecord;

const request = (
  over: Partial<PendingUploadMediaRecord> = {}
): UploadPendingRequest => ({
  uploadType: UploadType.Media,
  record: record(over),
});

const file = (text = 'audio') =>
  new File([text], 'take.webm', { type: 'audio/webm' });

const save = (key: string, over: Partial<PendingUploadMediaRecord> = {}) =>
  saveUploadPendingBlob({
    key,
    projectId: 'proj1',
    file: file(key),
    request: request(over),
  });

const deleteDb = () =>
  new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(LOCAL_MEDIA_DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });

afterEach(async () => {
  await closeLocalMediaDb();
  await deleteDb();
  jest.clearAllMocks();
});

describe('uploadPendingBlobs', () => {
  it('saves a recording as Upload Pending and lists it with its request', async () => {
    await save('k1');

    const [entry] = await listUploadPendingEntries('proj1');
    expect(entry).toMatchObject({
      key: 'k1',
      projectId: 'proj1',
      retryCount: 0,
      request: request(),
    });
    expect(entry.file.name).toBe('take.webm');
    expect(await entry.file.text()).toBe('k1');
  });

  it('lists only the given project, oldest first', async () => {
    await putLocalMediaBlob({
      clientTempId: 'late',
      projectId: 'proj1',
      status: 'uploadPending',
      blob: file(),
      createdAt: 200,
      uploadRequest: request(),
    });
    await putLocalMediaBlob({
      clientTempId: 'early',
      projectId: 'proj1',
      status: 'uploadPending',
      blob: file(),
      createdAt: 100,
      uploadRequest: request(),
    });
    await saveUploadPendingBlob({
      key: 'other',
      projectId: 'proj2',
      file: file(),
      request: request(),
    });

    expect((await listUploadPendingEntries('proj1')).map((e) => e.key)).toEqual(
      ['early', 'late']
    );
  });

  it('leaves out, and reports, a blob whose upload request is unusable', async () => {
    await putLocalMediaBlob({
      clientTempId: 'bad',
      projectId: 'proj1',
      status: 'uploadPending',
      blob: file(),
    });

    expect(await listUploadPendingEntries('proj1')).toEqual([]);
    expect(logError).toHaveBeenCalled();
    // The audio itself is kept.
    expect(await getLocalMediaBlob('bad')).toBeDefined();
  });

  it('leaves out a project resource an earlier build saved', async () => {
    // Re-uploading one would make a mediafile no section resource points to.
    await save('take');
    await saveUploadPendingBlob({
      key: 'resource',
      projectId: 'proj1',
      file: file(),
      request: { ...request(), uploadType: UploadType.ProjectResource },
    });

    expect((await listUploadPendingEntries('proj1')).map((e) => e.key)).toEqual(
      ['take']
    );
    // Still listed for the Pending Uploads dialog, where it can be discarded.
    expect(
      (await listUploadPendingEntriesForProjects(new Set(['proj1']))).map(
        (e) => e.key
      )
    ).toContain('resource');
  });

  it('finds the blob for a recording identity only when a passage scopes it', async () => {
    await save('k1');
    await save('k2', { passageId: '' });

    // save() stores the key as the audio, so k1's blob is 2 bytes.
    expect(await findUploadPendingKeyForIdentity('proj1', record(), 2)).toBe(
      'k1'
    );
    expect(
      await findUploadPendingKeyForIdentity(
        'proj1',
        record({ passageId: '' }),
        2
      )
    ).toBeUndefined();
    expect(
      await findUploadPendingKeyForIdentity('proj2', record(), 2)
    ).toBeUndefined();
  });

  it('does not reuse the blob of another recording with the same name (TT-7904)', async () => {
    // Every recording of a passage gets the same file name; another size is
    // another recording, so it gets its own key (and offline id).
    await save('k1');
    expect(
      await findUploadPendingKeyForIdentity('proj1', record(), 99)
    ).toBeUndefined();
  });

  it('reports whether a passage has an Upload Pending recording', async () => {
    await save('k1', { originalFile: 'any-name.webm' });

    expect(
      await hasUploadPendingForPassage('proj1', {
        planId: 'plan1',
        passageId: 'pass1',
        artifactTypeId: null,
      })
    ).toBe(true);
    expect(
      await hasUploadPendingForPassage('proj1', {
        planId: 'plan1',
        passageId: 'pass2',
      })
    ).toBe(false);
    expect(
      await hasUploadPendingForPassage('proj1', {
        planId: 'plan1',
        passageId: '',
      })
    ).toBe(false);
  });

  it('clears Upload Pending blobs for a passage, honoring filter and in-flight', async () => {
    await save('keep-other', { passageId: 'pass2' });
    await save('drop');
    await save('keep-filter', { originalFile: 'keep.webm' });
    await save('busy');
    claimUploadPending('busy');

    await clearUploadPendingForPassage(
      'proj1',
      { planId: 'plan1', passageId: 'pass1', artifactTypeId: null },
      (r) => r.originalFile !== 'keep.webm'
    );
    releaseUploadPending('busy');

    expect(
      (await listUploadPendingEntries('proj1')).map((e) => e.key).sort()
    ).toEqual(['busy', 'keep-filter', 'keep-other'].sort());
  });

  it('spares the blobs named in keep when clearing a passage', async () => {
    await save('older-take');
    await save('imported-key', { originalFile: 'import.wav' });

    await clearUploadPendingForPassage(
      'proj1',
      { planId: 'plan1', passageId: 'pass1', artifactTypeId: null },
      undefined,
      { keep: ['imported-key'] }
    );

    expect((await listUploadPendingEntries('proj1')).map((e) => e.key)).toEqual(
      ['imported-key']
    );
  });

  it('counts a failed attempt and keeps the blob Upload Pending', async () => {
    await save('k1');
    await recordUploadPendingFailure('k1');

    const [entry] = await listUploadPendingEntries('proj1');
    expect(entry.retryCount).toBe(1);
  });

  it('marks Cloud-backed under the mediafile id and keeps the bytes', async () => {
    await save('k1');

    await settleUploadPending({
      key: 'k1',
      mediafileId: '42',
      projectId: 'proj1',
      identity: record(),
    });

    expect(await listUploadPendingEntries('proj1')).toEqual([]);
    const kept = await getLocalMediaBlob('42');
    expect(kept).toMatchObject({ status: 'cloudBacked', clientTempId: 'k1' });
    expect(await kept?.blob.text()).toBe('k1');
  });

  it('removes earlier Upload Pending attempts of the same passage recording', async () => {
    await save('k0');
    await save('k1');
    await save('other-take', { originalFile: 'other.webm' });

    await settleUploadPending({
      key: 'k1',
      mediafileId: '42',
      projectId: 'proj1',
      identity: record(),
    });

    expect((await listUploadPendingEntries('proj1')).map((e) => e.key)).toEqual(
      ['other-take']
    );
  });

  // TT-7904 (A1): a PUT that failed gave no version, so the next recording
  // got the same name; a different size means a different recording.
  it.each([
    ['A settles', 'take-a', 'take-bb'],
    ['B settles', 'take-bb', 'take-a'],
  ])(
    'keeps a same-named take of another size when %s',
    async (_, settled, other) => {
      await save('take-a');
      await save('take-bb');

      await settleUploadPending({
        key: settled,
        mediafileId: '42',
        projectId: 'proj1',
        identity: record(),
      });

      expect(
        (await listUploadPendingEntries('proj1')).map((e) => e.key)
      ).toEqual([other]);
    }
  );

  it('drops no other take when a Retry settles', async () => {
    await save('k0');
    await save('k1');

    await settleUploadPending({
      key: 'k1',
      mediafileId: '42',
      projectId: 'proj1',
      identity: record(),
      retry: true,
    });

    expect((await listUploadPendingEntries('proj1')).map((e) => e.key)).toEqual(
      ['k0']
    );
  });

  it('keeps same-named Upload Pending blobs that no passage scopes', async () => {
    await save('old', { passageId: '' });
    await save('k1', { passageId: '' });

    await settleUploadPending({
      key: 'k1',
      mediafileId: '42',
      projectId: 'proj1',
      identity: record({ passageId: '' }),
    });

    expect((await listUploadPendingEntries('proj1')).map((e) => e.key)).toEqual(
      ['old']
    );
    expect(await listLocalMediaBlobsByProject('proj1')).toHaveLength(2);
  });

  it('does not remove an earlier attempt that is uploading right now', async () => {
    await save('k0');
    await save('k1');
    claimUploadPending('k0');

    await settleUploadPending({
      key: 'k1',
      mediafileId: '42',
      projectId: 'proj1',
      identity: record(),
    });
    releaseUploadPending('k0');

    expect((await listUploadPendingEntries('proj1')).map((e) => e.key)).toEqual(
      ['k0']
    );
  });
});

describe('Upload Pending claims', () => {
  it('lets one upload hold a key at a time', () => {
    expect(claimUploadPending('k')).toBe(true);
    expect(claimUploadPending('k')).toBe(false);
    expect(isUploadPendingInFlight('k')).toBe(true);
    releaseUploadPending('k');
    expect(isUploadPendingInFlight('k')).toBe(false);
    expect(claimUploadPending('k')).toBe(true);
    releaseUploadPending('k');
  });

  // TT-7913: a catch-up ITF is built only once the take being sent is done.
  it('tells when no upload is in flight', async () => {
    await expect(whenUploadPendingIdle()).resolves.toBeUndefined();
    claimUploadPending('a');
    claimUploadPending('b');
    let idle = false;
    const waiting = whenUploadPendingIdle().then(() => {
      idle = true;
    });
    releaseUploadPending('a');
    await Promise.resolve();
    expect(idle).toBe(false);
    releaseUploadPending('b');
    await waiting;
    expect(idle).toBe(true);
  });
});

describe('isUploadPendingRequest', () => {
  it('accepts a request with or without restore links', () => {
    expect(isUploadPendingRequest(request())).toBe(true);
    expect(
      isUploadPendingRequest({
        ...request(),
        restore: { kind: 'title', sectionId: 's1' },
      })
    ).toBe(true);
  });

  // useMediaUpload builds planId with remoteIdNum (parseInt), so a recording
  // made online carries a numeric plan id; offline it is the local UUID.
  it('accepts a numeric remote plan id', () => {
    expect(
      isUploadPendingRequest({
        ...request(),
        record: { ...record(), planId: 4576 as unknown as string },
      })
    ).toBe(true);
  });

  it.each([
    ['nothing', undefined],
    ['an unknown upload type', { ...request(), uploadType: 99 }],
    ['no record', { uploadType: UploadType.Media }],
    ['a record without a file name', { ...request(), record: { planId: 'p' } }],
    ['a restore without a kind', { ...request(), restore: {} }],
  ])('rejects %s', (_label, value) => {
    expect(isUploadPendingRequest(value)).toBe(false);
  });
});

describe('discardUploadPendingForProject (ADR 0017 / step 05)', () => {
  it('deletes Upload Pending for the project and keeps Cloud-backed', async () => {
    await save('pending-a');
    await putLocalMediaBlob({
      mediafileId: 'cloud-a',
      projectId: 'proj1',
      status: 'cloudBacked',
      blob: file('cloud'),
      contentType: 'audio/webm',
    });
    await saveUploadPendingBlob({
      key: 'pending-b',
      projectId: 'proj2',
      file: file('b'),
      request: request(),
    });

    const deleted = await discardUploadPendingForProject('proj1');

    expect(deleted).toBe(1);
    expect(await listUploadPendingEntries('proj1')).toEqual([]);
    expect(await getLocalMediaBlob('cloud-a')).toMatchObject({
      status: 'cloudBacked',
    });
    expect(await listUploadPendingEntries('proj2')).toHaveLength(1);
  });

  it('notifies subscribers when Upload Pending is discarded', async () => {
    await save('pending-a');
    const onChange = jest.fn();
    const unsubscribe = subscribeUploadPendingBlobs(onChange);

    await discardUploadPendingForProject('proj1');

    expect(onChange).toHaveBeenCalled();
    unsubscribe();
  });

  it('discards a single Upload Pending blob after confirm', async () => {
    await save('only');
    expect(await discardUploadPendingBlob('only')).toBe(true);
    expect(await listUploadPendingEntries('proj1')).toEqual([]);
  });
});

describe('listUploadPendingEntriesForProjects', () => {
  it('lists Upload Pending in the given projects, oldest first', async () => {
    await saveUploadPendingBlob({
      key: 'later',
      projectId: 'proj2',
      file: file('later'),
      request: request({ originalFile: 'later.webm' }),
    });
    // Force an older createdAt on the second save by writing directly.
    await putLocalMediaBlob({
      clientTempId: 'earlier',
      projectId: 'proj1',
      status: 'uploadPending',
      blob: file('earlier'),
      contentType: 'audio/webm',
      createdAt: 1,
      uploadRequest: request({ originalFile: 'earlier.webm' }),
    });

    await saveUploadPendingBlob({
      key: 'otherUser',
      projectId: 'proj3',
      file: file('otherUser'),
      request: request({ originalFile: 'otherUser.webm' }),
    });

    const mine = new Set(['proj1', 'proj2']);
    const all = await listUploadPendingEntriesForProjects(mine);
    expect(all.map((e) => e.key)).toEqual(['earlier', 'later']);
    expect(await uploadPendingBlobCountForProjects(mine)).toBe(2);
  });
});

describe('held changes', () => {
  it('a re-save before the upload keeps the changes held on the take', async () => {
    await save('k1');
    const segments = {
      op: 'replaceAttribute',
      record: { type: 'mediafile', id: 'k1' },
      attribute: 'segments',
      value: '[{"name":"clause"}]',
    } as const;
    await holdUploadPendingOps('k1', [segments]);

    // The drain saves the take again before each cloud attempt.
    await save('k1');

    expect(await uploadPendingHeldOps('k1')).toEqual([segments]);
  });
});

// Save makes an autosave permanent by renaming its mediafile (promoteAutosave);
// for a take not on the server yet, the rename is held on its blob.
describe('an autosave renamed by Save', () => {
  const passage = { planId: 'plan1', passageId: 'pass1', artifactTypeId: '' };
  const autosave = { originalFile: 'take_autosave.webm' };
  const isAutosave = (r: PendingUploadMediaRecord) =>
    r.originalFile.includes('_autosave');
  const pending = async () =>
    (await listUploadPendingEntries('proj1')).map((e) => [
      e.key,
      e.request.record.originalFile,
      e.file.name,
    ]);

  beforeEach(async () => {
    await save('saved', autosave);
    await holdUploadPendingOps('saved', [
      {
        op: 'replaceAttribute',
        record: { type: 'mediafile', id: 'saved' },
        attribute: 'originalFile',
        value: 'take.webm',
      },
    ]);
  });

  it('is kept when the passage autosaves are cleared', async () => {
    await save('unsaved', autosave);

    await clearUploadPendingForPassage('proj1', passage, isAutosave);

    expect(await pending()).toEqual([['saved', 'take.webm', 'take.webm']]);
  });

  it('is kept when a later autosave of the passage reaches the cloud', async () => {
    await save('later', autosave);

    await settleUploadPending({
      key: 'later',
      mediafileId: '42',
      projectId: 'proj1',
      identity: record(autosave),
    });

    expect((await pending()).map(([key]) => key)).toEqual(['saved']);
  });

  it('is kept when a catch-up ITF carried a later autosave', async () => {
    await save('later', autosave);

    await settleUploadPendingFromItf(['later'], () => '42');

    expect((await pending()).map(([key]) => key)).toEqual(['saved']);
  });

  it('does not drop a newer autosave when a catch-up ITF carried it', async () => {
    await save('newer', autosave);

    await settleUploadPendingFromItf(['saved'], () => '42');

    expect((await pending()).map(([key]) => key)).toEqual(['newer']);
  });

  it('keeps its new name when an attempt saves it again under the old one', async () => {
    await save('saved', autosave);

    expect(await pending()).toEqual([['saved', 'take.webm', 'take.webm']]);
  });
});

describe('kept cloud row (TT-7907)', () => {
  it('a failed PUT records the kept cloud row on the blob', async () => {
    await save('k1');

    await recordUploadPendingFailure('k1', '42');

    const [entry] = await listUploadPendingEntries('proj1');
    expect(entry.retryCount).toBe(1);
    expect(entry.request.keptMediafileId).toBe('42');
  });

  it('discarding the take queues exactly its kept cloud row for delete', async () => {
    await save('k1');
    await recordUploadPendingFailure('k1', '42');

    expect(await discardUploadPendingBlob('k1')).toBe(true);

    expect(mockQueueKeptRowDelete.mock.calls).toEqual([['42']]);
  });

  it('clearing a passage queues the kept cloud row of each take it drops', async () => {
    await save('k1');
    await recordUploadPendingFailure('k1', '42');
    await save('k2', { originalFile: 'other.webm' });
    await recordUploadPendingFailure('k2', '43');
    await save('busy', { originalFile: 'busy.webm' });
    await recordUploadPendingFailure('busy', '44');
    await save('new', { originalFile: 'new.webm' });
    await recordUploadPendingFailure('new', '45');
    await save('filtered', { originalFile: 'skip.webm' });
    await recordUploadPendingFailure('filtered', '46');
    claimUploadPending('busy');

    await clearUploadPendingForPassage(
      'proj1',
      { planId: 'plan1', passageId: 'pass1', artifactTypeId: null },
      (r) => r.originalFile !== 'skip.webm',
      { keep: ['new'] }
    );
    releaseUploadPending('busy');

    expect(mockQueueKeptRowDelete.mock.calls).toEqual([['42'], ['43']]);
  });

  it('a later attempt saving the blob again keeps the kept cloud row', async () => {
    // Each upload attempt re-saves the blob before its POST; that POST gets
    // the same row back (same offline id), so the record must survive.
    await save('k1');
    await recordUploadPendingFailure('k1', '42');

    await save('k1');
    await discardUploadPendingBlob('k1');

    expect(mockQueueKeptRowDelete.mock.calls).toEqual([['42']]);
  });

  it('discarding a take with no kept cloud row queues nothing', async () => {
    await save('k1');
    await recordUploadPendingFailure('k1');

    await discardUploadPendingBlob('k1');

    expect(mockQueueKeptRowDelete).not.toHaveBeenCalled();
  });

  it('a finished PUT clears the kept cloud row, so discard deletes nothing', async () => {
    await save('k1');
    await recordUploadPendingFailure('k1', '42');

    await markUploadPendingAudioSent('k1', '42');
    await discardUploadPendingBlob('k1');

    expect(mockQueueKeptRowDelete).not.toHaveBeenCalled();
  });

  it('does not queue a delete while the take is uploading', async () => {
    // That upload may PUT to the same row and succeed.
    await save('k1');
    await recordUploadPendingFailure('k1', '42');
    claimUploadPending('k1');

    await discardUploadPendingBlob('k1');
    releaseUploadPending('k1');

    expect(mockQueueKeptRowDelete).not.toHaveBeenCalled();
  });

  it('does not queue a delete for a take already Cloud-backed', async () => {
    await save('k1');
    await recordUploadPendingFailure('k1', '42');
    await settleUploadPending({
      key: 'k1',
      mediafileId: '42',
      projectId: 'proj1',
      identity: record(),
    });

    // TT-7904: it reached the cloud (in another tab, say) since it was
    // listed, so it is no longer Upload Pending and is not discarded.
    expect(await discardUploadPendingBlob('k1')).toBe(false);

    expect(mockQueueKeptRowDelete).not.toHaveBeenCalled();
    expect(await getLocalMediaBlob('42')).toMatchObject({
      status: 'cloudBacked',
    });
  });

  it('ignores a stored kept id that is not a server id', async () => {
    await putLocalMediaBlob({
      clientTempId: 'k1',
      projectId: 'proj1',
      status: 'uploadPending',
      blob: file(),
      uploadRequest: { ...request(), keptMediafileId: 'bogus' },
    });

    expect(await listUploadPendingEntries('proj1')).toHaveLength(1);
    await discardUploadPendingBlob('k1');

    expect(mockQueueKeptRowDelete).not.toHaveBeenCalled();
  });
});
