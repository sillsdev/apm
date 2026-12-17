import JSONAPISource, { type JSONAPISourceSettings } from '@orbit/jsonapi';
import {
  RecordKeyMap,
  RecordSchema,
  RecordTransformBuilder,
  type InitializedRecord,
  type RecordOperation,
  type RecordTransform,
} from '@orbit/records';
import MemorySource from '@orbit/memory';
import { ReplaySafeJSONAPISource } from './replaySafeJsonApiSource';
import { serializersSettings } from '../serializers/serializersFor';

const schema = new RecordSchema({
  models: {
    comment: {
      keys: { remoteId: {} },
      attributes: { commentText: { type: 'string' } },
      relationships: { discussion: { kind: 'hasOne', type: 'discussion' } },
    },
    discussion: {
      keys: { remoteId: {} },
      attributes: { subject: { type: 'string' } },
    },
  },
});

type SourceConstructor = new (settings: JSONAPISourceSettings) => JSONAPISource;

interface SentRequest {
  method: string;
  url: string;
  id?: string;
}

const jsonResponse = (status: number, body: unknown) => ({
  status,
  statusText: String(status),
  headers: { get: () => 'application/vnd.api+json' },
  json: async () => body,
});

const setup = (SourceClass: SourceConstructor) => {
  const sent: SentRequest[] = [];
  const bodies: Record<string, unknown>[] = [];
  const network = { failNextDiscussionPatch: true, commentDeleted: false };
  const keyMap = new RecordKeyMap();
  keyMap.pushRecord({
    type: 'discussion',
    id: 'd-local',
    keys: { remoteId: '7' },
  });
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const { data } = JSON.parse(init.body as string);
    bodies.push(data);
    sent.push({ method: init.method ?? '', url, id: data.id });
    if (init.method === 'POST') {
      // What JsonApiDotNetCore does with client-generated ids disabled
      return data.id
        ? jsonResponse(403, { errors: [{ status: '403' }] })
        : jsonResponse(201, { data: { ...data, id: '42' } });
    }
    if (url.includes('discussions') && network.failNextDiscussionPatch) {
      network.failNextDiscussionPatch = false;
      throw new TypeError('Failed to fetch');
    }
    if (url.includes('comments') && network.commentDeleted) {
      return jsonResponse(404, {});
    }
    return { status: 204, headers: { get: () => null } };
  }) as unknown as typeof fetch;
  const remote = new SourceClass({
    schema,
    keyMap,
    name: 'remote',
    namespace: 'api',
    host: 'http://test',
    serializerSettingsFor: serializersSettings(),
    defaultTransformOptions: { useRemoteId: true },
  });
  return { remote, sent, bodies, keyMap, network };
};

/** The shape useSaveComment pushes: add the comment, then touch its discussion */
const saveCommentOps = (): RecordOperation[] => {
  const t = new RecordTransformBuilder();
  return [
    t
      .addRecord({
        type: 'comment',
        id: 'c-local',
        attributes: { commentText: 'hi' },
        relationships: {
          discussion: { data: { type: 'discussion', id: 'd-local' } },
        },
      } as InitializedRecord)
      .toOperation(),
    t
      .replaceAttribute({ type: 'discussion', id: 'd-local' }, 'subject', 's')
      .toOperation(),
  ];
};

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

const failThenRetry = async (SourceClass: SourceConstructor) => {
  const context = setup(SourceClass);
  const pending = context.remote.update(saveCommentOps());
  await expect(pending).rejects.toThrow('Failed to fetch');
  return context;
};

const summary = (sent: SentRequest[]) =>
  sent.map((s) => `${s.method} ${s.url.split('/api/')[1]}`);

describe('replaying a save whose create already reached the server', () => {
  // Documents why the subclass exists; if this fails after an Orbit upgrade,
  // the subclass may no longer be needed.
  it('is refused by the API with the stock JSONAPISource', async () => {
    const { remote, sent } = await failThenRetry(JSONAPISource);

    await expect(remote.requestQueue.retry()).rejects.toThrow('403');

    expect(sent.at(-1)).toMatchObject({ method: 'POST', id: '42' });
  });

  it('updates the created record and finishes the save', async () => {
    const { remote, sent } = await failThenRetry(ReplaySafeJSONAPISource);

    await remote.requestQueue.retry();

    expect(summary(sent)).toEqual([
      'POST comments',
      'PATCH discussions/7',
      'PATCH comments/42',
      'PATCH discussions/7',
    ]);
    expect(remote.requestQueue.length).toBe(0);
  });

  it('sends the same content in the update as in the create', async () => {
    const { remote, bodies } = await failThenRetry(ReplaySafeJSONAPISource);

    await remote.requestQueue.retry();

    const [created, , updated] = bodies;
    expect(created).toMatchObject({
      attributes: { 'comment-text': 'hi' },
      relationships: { discussion: { data: { id: '7' } } },
    });
    expect(updated).toEqual({ ...created, id: '42' });
  });

  it('fails when the created record is no longer on the server', async () => {
    const { remote, network } = await failThenRetry(ReplaySafeJSONAPISource);
    network.commentDeleted = true;

    await expect(remote.requestQueue.retry()).rejects.toMatchObject({
      response: { status: 404 },
    });
  });

  it('gives the record in memory its server id', async () => {
    const { remote, keyMap } = await failThenRetry(ReplaySafeJSONAPISource);
    const memory = new MemorySource({ schema, keyMap });
    await memory.update(saveCommentOps()[0]!);
    remote.on('transform', (transform: RecordTransform) =>
      memory.sync(transform)
    );

    await remote.requestQueue.retry();

    const comment = memory.cache.query<InitializedRecord>((q) =>
      q.findRecord({ type: 'comment', id: 'c-local' })
    );
    expect(comment.keys?.remoteId).toBe('42');
  });
});

it('still creates a new record with a POST that carries no id', async () => {
  const { remote, sent } = setup(ReplaySafeJSONAPISource);

  await remote.update(saveCommentOps()[0]!);

  expect(sent).toEqual([
    { method: 'POST', url: 'http://test/api/comments', id: undefined },
  ]);
});
