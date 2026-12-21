import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  filterApmDataSnapshotByChapters,
  remapApmDataSnapshot,
} from './burrito-apmdata.mjs';
import {
  buildBurritoResources,
  uniqueMediaFilename,
} from './burrito-resources.mjs';

const ref = (type, id) => ({ data: id ? { type, id } : null });
const relId = (record, name) => record?.relationships?.[name]?.data?.id ?? null;

const media = (id, attributes, rels = {}) => ({
  type: 'mediafiles',
  id,
  attributes: { 'version-number': 1, ...attributes },
  relationships: {
    'artifact-type': ref('artifacttypes', rels.type ?? 'type-resource'),
    'source-media': ref('mediafiles', rels.source),
    plan: ref('plans', rels.plan),
    passage: ref('passages', rels.passage),
    'resource-passage': ref('passages', rels.resourcePassage),
  },
});

const sectionResource = (id, sectionId, passageId, mediaId, stepId) => ({
  type: 'sectionresources',
  id,
  attributes: { 'sequence-num': 1, description: id },
  relationships: {
    section: ref('sections', sectionId),
    passage: ref('passages', passageId),
    mediafile: ref('mediafiles', mediaId),
    'org-workflow-step': ref('orgworkflowsteps', stepId),
  },
});

/**
 * Online exports number each table from 1, so a section, a passage and a
 * step can all have id "1".
 */
function snapshotWith({ mediafiles = [], sectionResources = [] }) {
  return {
    sections: [
      {
        type: 'sections',
        id: '1',
        attributes: { sequencenum: 1, name: 'S1' },
        relationships: {
          plan: ref('plans', 'plan-1'),
          passages: { data: [{ type: 'passages', id: '1' }] },
        },
      },
    ],
    passages: [
      {
        type: 'passages',
        id: '1',
        attributes: { sequencenum: 1, reference: '1:1-4' },
        relationships: { section: ref('sections', '1') },
      },
    ],
    orgWorkflowSteps: [
      {
        type: 'orgworkflowsteps',
        id: '1',
        attributes: { name: 'Internalize', tool: '{"tool":"resource"}' },
        relationships: {},
      },
    ],
    mediafiles,
    sectionResources,
    artifactTypes: ['resource', 'sharedresource', 'projectresource'].map(
      (typename) => ({
        type: 'artifacttypes',
        id: `type-${typename}`,
        attributes: { typename },
      })
    ),
    artifactCategories: [],
  };
}

function build(snapshot, { ingredients = {}, files } = {}) {
  let seq = 0;
  const context = {
    generateId: () => `new-${++seq}`,
    createdAt: '2026-01-01T00:00:00.000Z',
    user: { id: 'user-new' },
    organization: { id: 'org-new' },
    plan: { id: 'plan-new' },
  };
  const remapped = remapApmDataSnapshot(snapshot, context);
  const fileKeys = files ?? new Set(Object.keys(ingredients));
  const result = buildBurritoResources({
    snapshot,
    idMaps: remapped.idMaps,
    ingredients,
    context: {
      ...context,
      project: { id: 'project-new' },
      defaultStepId: null,
      artifactTypeId: (typename) => `new-type-${typename}`,
      artifactCategoryId: () => null,
      mediaFilename: (key) => key,
      hasFile: (key) => fileKeys.has(key),
    },
  });
  return { remapped, ...result };
}

const audioIngredient = (apmId) => ({
  mimeType: 'audio/mpeg',
  properties: { 'x-apmId': apmId },
});

test('ids shared by a section, a passage and a step map to the right new records', () => {
  const { remapped, sectionResources, mediafiles } = build(
    snapshotWith({
      mediafiles: [media('1', { 'original-file': 'a.mp3' })],
      sectionResources: [sectionResource('1', '1', '1', '1', '1')],
    }),
    { ingredients: { 'a.mp3': audioIngredient('1') } }
  );
  const [resource] = sectionResources;
  assert.equal(relId(resource, 'section'), remapped.sections[0].id);
  assert.equal(relId(resource, 'passage'), remapped.passages[0].id);
  assert.equal(
    relId(resource, 'orgWorkflowStep'),
    remapped.orgWorkflowSteps[0].id
  );
  assert.equal(mediafiles.length, 1);
  assert.equal(relId(remapped.passages[0], 'section'), remapped.sections[0].id);
  assert.deepEqual(
    remapped.sections[0].relationships.passages.data.map((p) => p.id),
    [remapped.passages[0].id]
  );
});

test('a passage clip keeps its passage, so reconfiguring finds it', () => {
  const { remapped, mediafiles } = build(
    snapshotWith({
      mediafiles: [
        media(
          'm-source',
          { 'original-file': 'chapter.mp3' },
          { type: 'type-projectresource', plan: 'plan-1' }
        ),
        media(
          'm-clip',
          { 'original-file': 'chapter.mp3' },
          { source: 'm-source', passage: '1', resourcePassage: '1' }
        ),
      ],
      sectionResources: [sectionResource('r', '1', '1', 'm-clip', '1')],
    }),
    { ingredients: { 'chapter.mp3': audioIngredient('m-source') } }
  );
  const clip = mediafiles.find((m) => relId(m, 'sourceMedia'));
  assert.equal(relId(clip, 'passage'), remapped.passages[0].id);
  assert.equal(relId(clip, 'resourcePassage'), remapped.passages[0].id);
  const source = mediafiles.find((m) => m.id === relId(clip, 'sourceMedia'));
  assert.equal(relId(source, 'passage'), null);
});

test('a passage the export does not hold is not linked', () => {
  const { mediafiles } = build(
    snapshotWith({
      mediafiles: [
        media(
          'm-shared',
          { 'original-file': 's.mp3' },
          { type: 'type-sharedresource', resourcePassage: '99' }
        ),
      ],
      sectionResources: [sectionResource('r', '1', null, 'm-shared', '1')],
    }),
    { ingredients: { 's.mp3': audioIngredient('m-shared') } }
  );
  assert.equal(relId(mediafiles[0], 'resourcePassage'), null);
  assert.equal(relId(mediafiles[0], 'passage'), null);
});

test('a Faithbridge link stays a link, not a text file', () => {
  const url = 'https://s3.example.com/aquifer/rom1.mp3';
  const { mediafiles, files, sectionResources } = build(
    snapshotWith({
      mediafiles: [
        media('m-fb', {
          'content-type': 'audio/mpeg/s3link',
          'original-file': url,
          'audio-url': null,
        }),
      ],
      sectionResources: [sectionResource('r', '1', null, 'm-fb', '1')],
    }),
    // The export writes the link as a text file carrying the media's id.
    {
      ingredients: {
        'r.link.txt': {
          mimeType: 'text/plain',
          properties: { 'x-apmId': 'm-fb' },
        },
      },
    }
  );
  assert.equal(sectionResources.length, 1);
  const [link] = mediafiles;
  assert.equal(link.attributes['content-type'], 'audio/mpeg/s3link');
  assert.equal(link.attributes['original-file'], url);
  assert.equal(link.attributes['audio-url'], null);
  assert.equal(files.size, 0);
});

test('a resource whose file is missing from the package is skipped', () => {
  const { mediafiles, sectionResources, files, missing } = build(
    snapshotWith({
      mediafiles: [media('m', { 'original-file': 'a.mp3' })],
      sectionResources: [sectionResource('gone', '1', null, 'm', '1')],
    }),
    { ingredients: { 'a.mp3': audioIngredient('m') }, files: new Set() }
  );
  assert.deepEqual(missing, ['gone']);
  assert.equal(sectionResources.length, 0);
  assert.equal(mediafiles.length, 0);
  assert.equal(files.size, 0);
});

test('general resources not assigned to a section are kept as plan media', () => {
  const { mediafiles, sectionResources, files, missing } = build(
    snapshotWith({
      mediafiles: [
        media(
          'm-general',
          { 'original-file': 'general.mp3' },
          { type: 'type-projectresource', plan: 'plan-1' }
        ),
        media(
          'm-general-nofile',
          { 'original-file': 'nofile.mp3', topic: 'No file' },
          { type: 'type-projectresource', plan: 'plan-1' }
        ),
        media(
          'm-other-plan',
          { 'original-file': 'other.mp3' },
          { type: 'type-projectresource', plan: 'plan-other' }
        ),
      ],
    }),
    {
      ingredients: {
        'general.mp3': audioIngredient('m-general'),
        'other.mp3': audioIngredient('m-other-plan'),
      },
    }
  );
  assert.equal(sectionResources.length, 0);
  assert.equal(mediafiles.length, 1);
  assert.equal(mediafiles[0].attributes['original-file'], 'general.mp3');
  assert.equal(relId(mediafiles[0], 'plan'), 'plan-new');
  assert.equal(
    relId(mediafiles[0], 'artifactType'),
    'new-type-projectresource'
  );
  assert.deepEqual([...files.values()], ['general.mp3']);
  assert.deepEqual(missing, ['No file']);
});

test('a clip of a section left out of the import is not kept as plan media', () => {
  const { mediafiles, sectionResources } = build(
    snapshotWith({
      mediafiles: [
        media(
          'm-clip',
          { 'original-file': 'clip.mp3' },
          { type: 'type-projectresource', plan: 'plan-1', passage: '9' }
        ),
      ],
      // Section 9 is not in the import, e.g. left out by the chapter filter.
      sectionResources: [sectionResource('r-clip', '9', '9', 'm-clip', '1')],
    }),
    { ingredients: { 'clip.mp3': audioIngredient('m-clip') } }
  );
  assert.equal(sectionResources.length, 0);
  assert.equal(mediafiles.length, 0);
});

test('a resource of a passage left out by the chapter filter is not imported', () => {
  const snapshot = snapshotWith({
    mediafiles: [
      media('m-ch1', { 'original-file': 'ch1.mp3' }),
      media('m-ch2', { 'original-file': 'ch2.mp3' }),
    ],
    sectionResources: [
      sectionResource('r-ch1', '1', '1', 'm-ch1', '1'),
      sectionResource('r-ch2', '1', '2', 'm-ch2', '1'),
    ],
  });
  snapshot.passages.push({
    type: 'passages',
    id: '2',
    attributes: { sequencenum: 2, reference: '2:1-3' },
    relationships: { section: ref('sections', '1') },
  });
  snapshot.sections[0].relationships.passages.data.push({
    type: 'passages',
    id: '2',
  });
  const chapterOf = (passage) => passage.attributes.reference.split(':')[0];
  const filtered = filterApmDataSnapshotByChapters(
    snapshot,
    (passage) => chapterOf(passage) === '1'
  );
  assert.deepEqual(
    filtered.sections[0].relationships.passages.data.map((p) => p.id),
    ['1']
  );
  assert.equal(filtered.chapterSectionCount, 1);

  const { sectionResources } = build(filtered, {
    ingredients: {
      'ch1.mp3': audioIngredient('m-ch1'),
      'ch2.mp3': audioIngredient('m-ch2'),
    },
  });
  assert.deepEqual(
    sectionResources.map((r) => r.attributes.description),
    ['r-ch1']
  );
});

test('filterApmDataSnapshotByChapters keeps sections with no chapter', () => {
  const snapshot = snapshotWith({});
  snapshot.sections.push({
    type: 'sections',
    id: 'book',
    attributes: { sequencenum: -4, name: 'Book' },
    relationships: { passages: { data: [{ type: 'passages', id: 'b' }] } },
  });
  snapshot.passages.push({
    type: 'passages',
    id: 'b',
    attributes: { reference: 'BOOK' },
    relationships: { section: ref('sections', 'book') },
  });
  const filtered = filterApmDataSnapshotByChapters(snapshot, (passage) =>
    passage.id === 'b' ? null : false
  );
  assert.deepEqual(
    filtered.sections.map((s) => s.id),
    ['book']
  );
  assert.deepEqual(
    filtered.passages.map((p) => p.id),
    ['b']
  );
  assert.equal(filtered.chapterSectionCount, 0);
  assert.deepEqual([...filtered.excludedPassageIds], ['1']);
});

test('uniqueMediaFilename numbers a name that is taken', () => {
  const taken = new Set(['a.mp3', 'a-2.mp3', 'noext']);
  const isTaken = (name) => taken.has(name);
  assert.equal(uniqueMediaFilename('b.mp3', isTaken), 'b.mp3');
  assert.equal(uniqueMediaFilename('a.mp3', isTaken), 'a-3.mp3');
  assert.equal(uniqueMediaFilename('noext', isTaken), 'noext-2');
  assert.equal(
    uniqueMediaFilename('', () => false),
    ''
  );
});
