import { getSegments, NamedRegions } from '../../../utils/namedSegments';

/**
 * How a chunk of a General Resource is displayed:
 * `<source media topic> -<title, or the reference when blank> <suffix>`.
 */
export const chunkDisplayName = (
  mediaTopic: string | undefined,
  title: string,
  reference: string,
  suffix: string
) => `${mediaTopic ? mediaTopic + ' -' : ''}${title || reference} ${suffix}`;

/**
 * The Title typed for a chunk in the chunking table, stored as the `label` of
 * the chunk's own ProjectResource region.
 */
export const readChunkTitle = (segments: string | undefined): string => {
  if (!segments) return '';
  try {
    const regions = JSON.parse(
      getSegments(NamedRegions.ProjectResource, segments)
    );
    const label = Array.isArray(regions) ? regions[0]?.label : undefined;
    return typeof label === 'string' ? label : '';
  } catch {
    return '';
  }
};
