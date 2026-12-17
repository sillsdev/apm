import JSONAPISource, {
  ClientError,
  TransformRequestProcessors,
  type AddRecordRequest,
  type RecordTransformRequest,
  type TransformRequestProcessor,
  type UpdateRecordRequest,
} from '@orbit/jsonapi';
import { buildTransform } from '@orbit/data';
import type { RecordOperation } from '@orbit/records';
import { remoteId } from '../crud/remoteId';

/** Sends an add the server already has as a PATCH, and gives memory its id. */
const replayAddAsUpdate =
  (
    { record, options }: AddRecordRequest,
    existingRemoteId: string
  ): TransformRequestProcessor =>
  async (requestProcessor) => {
    const updateRequest: UpdateRecordRequest = {
      op: 'updateRecord',
      record,
      options,
    };
    const response = await TransformRequestProcessors.updateRecord(
      requestProcessor,
      updateRequest
    );
    // Orbit treats a 404 as success. Here it means the record is no longer on
    // the server, so fail rather than silently lose the user's save.
    const httpResponse = response.details?.response;
    if (httpResponse?.status === 404) {
      const notFound = new ClientError(httpResponse.statusText || 'Not Found');
      notFound.response = httpResponse;
      throw notFound;
    }
    // The create's own response was lost with the failed attempt, and a PATCH
    // usually answers 204, so hand memory the server id here.
    return {
      ...response,
      transforms: [
        buildTransform<RecordOperation>({
          op: 'replaceKey',
          record: { type: record.type, id: record.id },
          key: 'remoteId',
          value: existingRemoteId,
        }),
        ...(response.transforms ?? []),
      ],
    };
  };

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
    if (request.op === 'addRecord' && this.keyMap) {
      const { type, id } = request.record;
      const existingRemoteId = remoteId(type, id, this.keyMap);
      if (existingRemoteId) return replayAddAsUpdate(request, existingRemoteId);
    }
    return super.getTransformRequestProcessor(request);
  }
}
