import JSONAPISource, {
  TransformRequestProcessors,
  type RecordTransformRequest,
  type TransformRequestProcessor,
} from '@orbit/jsonapi';
import { buildTransform } from '@orbit/data';
import type { RecordOperation } from '@orbit/records';

const REMOTE_ID_KEY = 'remoteId';

/**
 * A JSONAPISource whose updates can be retried after they partly succeeded.
 *
 * Orbit sends one transform as several requests and, on retry, replays all of
 * them. If the create reached the server but a later request failed, the keyMap
 * already holds the new record's server id, so the replay POSTs the record with
 * that id and the API refuses it ("The use of client-generated IDs is
 * disabled"). The save was then reported as failed, rolled back in memory, and
 * its remaining requests were dropped.
 *
 * A record the server already knows is sent as a PATCH instead, which also
 * lets the rest of the transform go through.
 */
export class ReplaySafeJSONAPISource extends JSONAPISource {
  protected override getTransformRequestProcessor(
    request: RecordTransformRequest
  ): TransformRequestProcessor {
    if (request.op === 'addRecord') {
      const { type, id } = request.record;
      const remoteId = this.keyMap?.idToKey(type, REMOTE_ID_KEY, id);
      if (remoteId) return updateExisting(remoteId);
    }
    return super.getTransformRequestProcessor(request);
  }
}

const updateExisting =
  (remoteId: string): TransformRequestProcessor =>
  async (requestProcessor, request) => {
    const { type, id } = request.record;
    const response = await TransformRequestProcessors.updateRecord(
      requestProcessor,
      // Safe cast: an addRecord request differs from an updateRecord one only
      // in its op.
      { ...request, op: 'updateRecord' } as RecordTransformRequest
    );
    // The create's own response was lost with the failed attempt, and a PATCH
    // usually answers 204, so hand memory the server id here.
    return {
      ...response,
      transforms: [
        buildTransform<RecordOperation>({
          op: 'replaceKey',
          record: { type, id },
          key: REMOTE_ID_KEY,
          value: remoteId,
        }),
        ...(response.transforms ?? []),
      ],
    };
  };
