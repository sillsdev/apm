/**
 * Rebuild Internalize resources from the ApmData and x-resources burritos.
 */
import { relIdNamed, setRel } from './burrito-apmdata.mjs';

const RESOURCE_TYPE = 'resource';
const SHARED_RESOURCE_TYPE = 'sharedresource';

/** Text resources (markdown, links) keep their content in `original-file`. */
function isTextMedia(mediafile) {
  return /^text\//i.test(mediafile.attributes?.['content-type'] ?? '');
}

/**
 * @param {Record<string, { properties?: Record<string, unknown> }> | undefined} ingredients
 * @returns {Map<string, string>} exported mediafile id -> ingredient path
 */
export function mapIngredientsByApmId(ingredients) {
  const keysByApmId = new Map();
  for (const [key, ingredient] of Object.entries(ingredients ?? {})) {
    // Older exports wrote apmId; newer ones write x-apmId.
    const apmId =
      ingredient?.properties?.['x-apmId'] ?? ingredient?.properties?.apmId;
    if (apmId != null) {
      keysByApmId.set(String(apmId), key);
    }
  }
  return keysByApmId;
}

/** A clip's audio is its source's whole file, so either ingredient will do. */
function findMediaIngredient(mediafile, mediaById, keysByApmId) {
  const own = keysByApmId.get(mediafile.id);
  if (own) {
    return own;
  }
  const source = mediaById.get(relIdNamed(mediafile, 'sourceMedia'));
  const sameFile =
    source?.attributes?.['original-file'] ===
    mediafile.attributes?.['original-file'];
  return sameFile ? keysByApmId.get(source?.id) : undefined;
}

/**
 * @param {{
 *   snapshot: { sectionResources: any[]; mediafiles: any[]; artifactTypes: any[]; artifactCategories: any[] };
 *   idMap: Map<string, string>;
 *   ingredients: Record<string, any>;
 *   context: {
 *     generateId: () => string;
 *     createdAt: string;
 *     user: { id: string };
 *     plan: { id: string };
 *     project: { id: string };
 *     defaultStepId: string | null;
 *     artifactTypeId: (typename: string) => string;
 *     artifactCategoryId: (category: any) => string;
 *     mediaFilename: (ingredientKey: string) => string;
 *   };
 * }} input
 * @returns {{
 *   mediafiles: any[];
 *   sectionResources: any[];
 *   files: Map<string, string>;
 *   missing: string[];
 * }} `files` maps a PTF media filename to its ingredient path
 */
export function buildBurritoResources({
  snapshot,
  idMap,
  ingredients,
  context,
}) {
  const { generateId, createdAt, user } = context;
  const byId = (records) => new Map(records.map((r) => [r.id, r]));
  const mediaById = byId(snapshot.mediafiles);
  const typesById = byId(snapshot.artifactTypes);
  const categoriesById = byId(snapshot.artifactCategories);
  const keysByApmId = mapIngredientsByApmId(ingredients);

  const mediafiles = [];
  const sectionResources = [];
  const files = new Map();
  const missing = [];
  const newMediaIds = new Map();

  const cloneRecord = (record, attributes) => {
    const clone = {
      ...record,
      id: generateId(),
      attributes: {
        ...record.attributes,
        ...attributes,
        'date-created': createdAt,
        'date-updated': createdAt,
        'last-modified-by': -1,
      },
      // Exported relationships hold the old project's ids, so set each one anew.
      relationships: {},
    };
    setRel(clone, 'lastModifiedByUser', { type: 'user', id: user.id });
    return clone;
  };

  const fileAttributes = (media, key) => {
    const filename = context.mediaFilename(key);
    files.set(filename, key);
    return {
      'audio-url': `media/${filename}`,
      // Export may have converted the audio, so trust the ingredient's type.
      'content-type':
        ingredients[key]?.mimeType ?? media.attributes['content-type'],
    };
  };

  /** Returns the new id, or null when the burrito lacks the media's file. */
  const importMedia = (media) => {
    if (newMediaIds.has(media.id)) {
      return newMediaIds.get(media.id);
    }
    const key = isTextMedia(media)
      ? null
      : findMediaIngredient(media, mediaById, keysByApmId);
    if (key === undefined) {
      newMediaIds.set(media.id, null);
      return null;
    }
    const clone = cloneRecord(media, {
      ...(key ? fileAttributes(media, key) : { 'audio-url': null }),
      s3file: '',
      'resource-passage-id': null,
      'offline-id': '',
      'source-media-offline-id': '',
    });
    newMediaIds.set(media.id, clone.id);

    const typename =
      typesById.get(relIdNamed(media, 'artifactType'))?.attributes?.typename ??
      RESOURCE_TYPE;
    const category = categoriesById.get(relIdNamed(media, 'artifactCategory'));
    const source = mediaById.get(relIdNamed(media, 'sourceMedia'));
    const sourceId = source ? importMedia(source) : null;
    setRel(clone, 'artifactType', {
      type: 'artifacttype',
      // The shared passage is in another project, so keep a plain copy.
      id: context.artifactTypeId(
        typename === SHARED_RESOURCE_TYPE ? RESOURCE_TYPE : typename
      ),
    });
    setRel(
      clone,
      'artifactCategory',
      category
        ? {
            type: 'artifactcategory',
            id: context.artifactCategoryId(category),
          }
        : null
    );
    setRel(
      clone,
      'sourceMedia',
      sourceId ? { type: 'mediafile', id: sourceId } : null
    );
    setRel(clone, 'plan', { type: 'plan', id: context.plan.id });
    setRel(clone, 'recordedbyUser', { type: 'user', id: user.id });
    const stepId = idMap.get(relIdNamed(media, 'orgWorkflowStep'));
    setRel(
      clone,
      'orgWorkflowStep',
      stepId ? { type: 'orgworkflowstep', id: stepId } : null
    );
    setRel(clone, 'passage', null);
    setRel(clone, 'resourcePassage', null);
    mediafiles.push(clone);
    return clone.id;
  };

  for (const resource of snapshot.sectionResources) {
    // The export lists every project's section resources.
    const sectionId = idMap.get(relIdNamed(resource, 'section'));
    const media = mediaById.get(relIdNamed(resource, 'mediafile'));
    if (!sectionId || !media) {
      continue;
    }
    const mediaId = importMedia(media);
    if (!mediaId) {
      missing.push(
        resource.attributes?.description || media.attributes?.['original-file']
      );
      continue;
    }
    const passageId = idMap.get(relIdNamed(resource, 'passage'));
    const stepId =
      idMap.get(relIdNamed(resource, 'orgWorkflowStep')) ??
      context.defaultStepId;
    const clone = cloneRecord(resource, {});
    setRel(clone, 'section', { type: 'section', id: sectionId });
    setRel(clone, 'mediafile', { type: 'mediafile', id: mediaId });
    setRel(
      clone,
      'passage',
      passageId ? { type: 'passage', id: passageId } : null
    );
    setRel(
      clone,
      'orgWorkflowStep',
      stepId ? { type: 'orgworkflowstep', id: stepId } : null
    );
    setRel(clone, 'project', { type: 'project', id: context.project.id });
    sectionResources.push(clone);
  }

  return { mediafiles, sectionResources, files, missing };
}
