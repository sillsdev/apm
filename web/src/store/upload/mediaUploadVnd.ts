import _ from 'lodash';
import { MediaUpload } from './types';
import { MediaFileAttributes } from '../../model';

/** The JSON:API body for POST /api/mediafiles. */
export const toVnd = (record: unknown): MediaUpload => {
  const mediaA = record as MediaFileAttributes;
  const mediaRel = record as { [string: string]: string };
  const vnd: MediaUpload = {
    data: {
      type: 'mediafiles',
      attributes: {
        'version-number': mediaA.versionNumber,
        'original-file': mediaA.originalFile,
        'content-type': mediaA.contentType,
        'eaf-url': mediaA.eafUrl,
        // Stamped once per recording (see `stamped`) so retries resend it (TT-7922)
        'date-created': mediaA.dateCreated,
        'source-segments': mediaA.sourceSegments,
        'performed-by': mediaA.performedBy,
        topic: mediaA.topic,
        transcription: mediaA.transcription,
        languagebcp47: mediaA.languagebcp47,
      },
      relationships: {
        'last-modified-by-user': {
          data: {
            type: 'users',
            id: mediaRel.userId?.toString() || null,
          },
        },
      },
    },
  };
  if (mediaRel.passageId)
    vnd.data.relationships.passage = {
      data: { type: 'passages', id: mediaRel.passageId.toString() },
    };
  if (mediaRel.planId)
    vnd.data.relationships.plan = {
      data: { type: 'plans', id: mediaRel.planId.toString() },
    };
  if (mediaRel.artifactTypeId)
    vnd.data.relationships['artifact-type'] = {
      data: {
        type: 'artifacttypes',
        id: mediaRel.artifactTypeId.toString(),
      },
    };
  if (mediaRel.sourceMediaId)
    vnd.data.relationships['source-media'] = {
      data: { type: 'mediafiles', id: mediaRel.sourceMediaId.toString() },
    };
  if (mediaRel.recordedbyUserId)
    vnd.data.relationships['recordedby-user'] = {
      data: { type: 'users', id: mediaRel.recordedbyUserId.toString() },
    };
  return vnd;
};

/** The POST body with this take's offline id, when it has one (TT-7907). */
export const withOfflineId = (
  vnd: MediaUpload,
  offlineId: string | undefined
): MediaUpload =>
  offlineId
    ? {
        data: {
          ...vnd.data,
          attributes: { ...vnd.data.attributes, 'offline-id': offlineId },
        },
      }
    : vnd;

export const fromVnd = (data: MediaUpload): unknown => {
  const json = _.mapKeys(data.data.attributes, (v, k) => _.camelCase(k));
  json.id = data.data.id as number;
  json.stringId = json.id.toString();
  return json;
};
