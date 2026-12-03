import Memory from '@orbit/memory';
import {
  RecordKeyMap,
  RecordSchema,
  type InitializedRecord,
} from '@orbit/records';
import { getSerializer } from '../../serializers/getSerializer';
import { syncResource } from './syncResource';

const schema = new RecordSchema({
  models: {
    organization: { keys: { remoteId: {} }, attributes: {} },
    passage: { keys: { remoteId: {} }, attributes: {} },
    mediafile: {
      keys: { remoteId: {} },
      attributes: {
        originalFile: { type: 'string' },
        offlineId: { type: 'string' },
      },
      relationships: {
        passage: { kind: 'hasOne', type: 'passage' },
        sourceMedia: { kind: 'hasOne', type: 'mediafile' },
      },
    },
    intellectualproperty: {
      keys: { remoteId: {} },
      attributes: {
        rightsHolder: { type: 'string' },
        offlineId: { type: 'string' },
        offlineMediafileId: { type: 'string' },
      },
      relationships: {
        organization: { kind: 'hasOne', type: 'organization' },
        releaseMediafile: { kind: 'hasOne', type: 'mediafile' },
      },
    },
    group: {
      keys: { remoteId: {} },
      attributes: { name: { type: 'string' } },
      relationships: {
        members: { kind: 'hasMany', type: 'mediafile' },
      },
    },
  },
});

const setup = () => {
  const keyMap = new RecordKeyMap();
  const memory = new Memory({ schema, keyMap });
  const known = (type: string, id: string, remoteId: string) =>
    keyMap.pushRecord({ type, id, keys: { remoteId } });
  known('organization', 'org-local', '12');
  known('passage', 'psg-local', '34');
  known('mediafile', 'mf-online', '56');
  return { ser: getSerializer(memory), keyMap };
};

const one = (type: string, id: string) => ({ data: { type, id } });

describe('syncResource (TT-7928: the sync ITF carries local ids)', () => {
  it('sends a record made offline under its local id', () => {
    const { ser } = setup();
    const ip = {
      type: 'intellectualproperty',
      id: 'ip-local',
      attributes: { rightsHolder: 'Speaker', offlineId: 'ip-local' },
      relationships: {
        organization: one('organization', 'org-local'),
        releaseMediafile: one('mediafile', 'mf-local'),
      },
    } as InitializedRecord;

    const resource = syncResource(ser, ip);

    expect(resource.id).toBe('ip-local');
    expect(resource.type).toBe('intellectualproperties');
    // the offline-id attribute stays for older servers
    expect(resource.attributes?.['offline-id']).toBe('ip-local');
  });

  it('links a record made offline by its local id, a server record by its server id', () => {
    const { ser } = setup();
    const ip = {
      type: 'intellectualproperty',
      id: 'ip-local',
      attributes: { rightsHolder: 'Speaker' },
      relationships: {
        organization: one('organization', 'org-local'),
        releaseMediafile: one('mediafile', 'mf-local'),
      },
    } as InitializedRecord;

    const resource = syncResource(ser, ip);

    expect(resource.relationships?.['release-mediafile']?.data).toEqual({
      type: 'mediafiles',
      id: 'mf-local',
    });
    expect(resource.relationships?.organization?.data).toEqual({
      type: 'organizations',
      id: '12',
    });
  });

  it('leaves a server record and its server links as they were', () => {
    const { ser, keyMap } = setup();
    const take = {
      type: 'mediafile',
      id: 'mf-online',
      keys: { remoteId: '56' },
      attributes: { originalFile: 'take.wav' },
      relationships: {
        passage: one('passage', 'psg-local'),
        sourceMedia: { data: null },
      },
    } as unknown as InitializedRecord;
    keyMap.pushRecord(take);

    const resource = syncResource(ser, take);

    expect(resource).toEqual(ser.serialize(take));
    expect(resource.id).toBe('56');
    expect(resource.relationships?.passage?.data).toEqual({
      type: 'passages',
      id: '34',
    });
  });

  it('a server record linked to a take made offline gets the take by its local id', () => {
    const { ser, keyMap } = setup();
    const take = {
      type: 'mediafile',
      id: 'mf-online',
      keys: { remoteId: '56' },
      attributes: { originalFile: 'take.wav' },
      relationships: { sourceMedia: one('mediafile', 'mf-local') },
    } as InitializedRecord;
    keyMap.pushRecord(take);

    const resource = syncResource(ser, take);

    expect(resource.id).toBe('56');
    expect(resource.relationships?.['source-media']?.data).toEqual({
      type: 'mediafiles',
      id: 'mf-local',
    });
  });

  it('fills local ids into a to-many link, in order', () => {
    const { ser } = setup();
    const group = {
      type: 'group',
      id: 'grp-local',
      attributes: { name: 'g' },
      relationships: {
        members: {
          data: [
            { type: 'mediafile', id: 'mf-online' },
            { type: 'mediafile', id: 'mf-local' },
          ],
        },
      },
    } as InitializedRecord;

    const resource = syncResource(ser, group);

    expect(resource.relationships?.members?.data).toEqual([
      { type: 'mediafiles', id: '56' },
      { type: 'mediafiles', id: 'mf-local' },
    ]);
  });
});
