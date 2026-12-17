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
 * Orbit's retry replays a whole save, so a create that already worked is POSTed
 * again with its server id and the API answers 403. Send it as a PATCH instead.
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
