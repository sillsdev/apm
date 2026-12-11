import Memory from '@orbit/memory';
import { MediaFile, Plan } from '../model';
import { addPlanSlug } from '../utils/dataPath';
import { findRecord } from './tryFindRecord';
import { related } from './related';

/**
 * What to give dataPath to find a mediafile's local copy. A bare s3file or
 * originalFile gets the record's plan slug, as dataPath gives an S3 url.
 */
export const mediaLocalUrl = (media: MediaFile, memory: Memory) => {
  const attrs = media.attributes;
  if (attrs?.audioUrl) return attrs.audioUrl;
  const planRec = findRecord(memory, 'plan', related(media, 'plan')) as
    Plan | undefined; // findRecord is untyped; the table is plan
  return addPlanSlug(
    attrs?.s3file || attrs?.originalFile || '',
    planRec?.attributes?.slug
  );
};
