import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import AdmZip from 'adm-zip';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { transformBurritoToPTF } = require('./05-burrito-to-ptf.js');

const BOOK = 'RUT';
const PROJECT_FOLDER = 'TestProject';
const USER_ID = 'user-export-1';
const ORG_ID = 'org-export-1';
const PLAN_ID = 'plan-export-1';

/**
 * @returns {Buffer}
 */
function tinyWavBytes() {
  const sampleRate = 8000;
  const numChannels = 1;
  const bitsPerSample = 8;
  const dataSize = 8;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  return buffer;
}

/**
 * @param {number} count
 * @returns {unknown[]}
 */
function buildOrgWorkflowSteps(count) {
  return Array.from({ length: count }, (_, index) => {
    const seq = index + 1;
    return {
      type: 'orgworkflowsteps',
      id: `wf-export-${seq}`,
      attributes: {
        process: 'draft',
        name: `APMImportWF_${String(seq).padStart(2, '0')}`,
        sequencenum: seq,
        tool: '{"tool":"transcribe"}',
        permissions: '{}',
        'date-created': '2025-01-01T00:00:00.000Z',
        'date-updated': '2025-01-01T00:00:00.000Z',
      },
      relationships: {
        lastModifiedByUser: { data: { type: 'user', id: USER_ID } },
        organization: { data: { type: 'organization', id: ORG_ID } },
      },
    };
  });
}

/**
 * @returns {{ sections: unknown[]; passages: unknown[] }}
 */
function buildPlanStructure() {
  const sectionEmptyA = 'section-empty-a';
  const sectionAudio = 'section-audio';
  const sectionEmptyB = 'section-empty-b';
  const passageAudio = 'passage-audio';
  const passageMovement = 'passage-movement';
  const passageChapter = 'passage-chapter';
  const passageNote = 'passage-note';

  const sections = [
    {
      type: 'sections',
      id: sectionEmptyA,
      attributes: {
        sequencenum: 1,
        name: 'Empty Publishing Row A',
        state: '',
        level: 3,
        published: false,
        'publish-to': '{}',
        'date-created': '2025-01-01T00:00:00.000Z',
        'date-updated': '2025-01-01T00:00:00.000Z',
      },
      relationships: {
        lastModifiedByUser: { data: { type: 'user', id: USER_ID } },
        plan: { data: { type: 'plan', id: PLAN_ID } },
        passages: { data: [{ type: 'passage', id: passageMovement }] },
      },
    },
    {
      type: 'sections',
      id: sectionAudio,
      attributes: {
        sequencenum: 2,
        name: 'Audio Section',
        state: '',
        level: 3,
        published: false,
        'publish-to': '{}',
        'date-created': '2025-01-01T00:00:00.000Z',
        'date-updated': '2025-01-01T00:00:00.000Z',
      },
      relationships: {
        lastModifiedByUser: { data: { type: 'user', id: USER_ID } },
        plan: { data: { type: 'plan', id: PLAN_ID } },
        passages: { data: [{ type: 'passage', id: passageAudio }] },
      },
    },
    {
      type: 'sections',
      id: sectionEmptyB,
      attributes: {
        sequencenum: 3,
        name: 'Empty Publishing Row B',
        state: '',
        level: 3,
        published: false,
        'publish-to': '{}',
        'date-created': '2025-01-01T00:00:00.000Z',
        'date-updated': '2025-01-01T00:00:00.000Z',
      },
      relationships: {
        lastModifiedByUser: { data: { type: 'user', id: USER_ID } },
        plan: { data: { type: 'plan', id: PLAN_ID } },
        passages: { data: [] },
      },
    },
  ];

  const passages = [
    {
      type: 'passages',
      id: passageMovement,
      attributes: {
        sequencenum: 1,
        book: BOOK,
        reference: 'Movement 01',
        title: 'Movement 01',
        state: 'noMedia',
        'start-chapter': 0,
        'end-chapter': 0,
        'start-verse': 0,
        'end-verse': 0,
        'date-created': '2025-01-01T00:00:00.000Z',
        'date-updated': '2025-01-01T00:00:00.000Z',
      },
      relationships: {
        lastModifiedByUser: { data: { type: 'user', id: USER_ID } },
        section: { data: { type: 'section', id: sectionEmptyA } },
        mediafiles: { data: [] },
      },
    },
    {
      type: 'passages',
      id: passageChapter,
      attributes: {
        sequencenum: 2,
        book: BOOK,
        reference: '1',
        title: '1',
        state: 'noMedia',
        'start-chapter': 1,
        'end-chapter': 1,
        'start-verse': 0,
        'end-verse': 0,
        'date-created': '2025-01-01T00:00:00.000Z',
        'date-updated': '2025-01-01T00:00:00.000Z',
      },
      relationships: {
        lastModifiedByUser: { data: { type: 'user', id: USER_ID } },
        section: { data: { type: 'section', id: sectionEmptyA } },
        mediafiles: { data: [] },
      },
    },
    {
      type: 'passages',
      id: passageNote,
      attributes: {
        sequencenum: 3,
        book: BOOK,
        reference: 'Note 1',
        title: 'Note 1',
        state: 'noMedia',
        'start-chapter': 0,
        'end-chapter': 0,
        'start-verse': 0,
        'end-verse': 0,
        'date-created': '2025-01-01T00:00:00.000Z',
        'date-updated': '2025-01-01T00:00:00.000Z',
      },
      relationships: {
        lastModifiedByUser: { data: { type: 'user', id: USER_ID } },
        section: { data: { type: 'section', id: sectionEmptyA } },
        mediafiles: { data: [] },
      },
    },
    {
      type: 'passages',
      id: passageAudio,
      attributes: {
        sequencenum: 4,
        book: BOOK,
        reference: '1:1-5',
        title: '1:1-5',
        state: 'noMedia',
        'start-chapter': 1,
        'end-chapter': 1,
        'start-verse': 1,
        'end-verse': 5,
        'date-created': '2025-01-01T00:00:00.000Z',
        'date-updated': '2025-01-01T00:00:00.000Z',
      },
      relationships: {
        lastModifiedByUser: { data: { type: 'user', id: USER_ID } },
        section: { data: { type: 'section', id: sectionAudio } },
        mediafiles: { data: [] },
      },
    },
  ];

  return { sections, passages };
}

/**
 * @param {string} rootDir
 * @param {number} orgWorkflowStepCount
 * @returns {Promise<void>}
 */
async function writeApmDataBurrito(rootDir, orgWorkflowStepCount) {
  const apmRoot = path.join(rootDir, 'apmdata');
  const projectRoot = path.join(apmRoot, PROJECT_FOLDER);
  const dataDir = path.join(projectRoot, 'data');
  await fs.mkdir(dataDir, { recursive: true });

  const { sections, passages } = buildPlanStructure();
  const orgWorkflowSteps = buildOrgWorkflowSteps(orgWorkflowStepCount);
  const scope = { [BOOK]: [] };

  /**
   * @param {string} fileName
   * @param {unknown} data
   * @returns {Promise<void>}
   */
  const writeTable = async (fileName, data) => {
    await fs.writeFile(
      path.join(dataDir, fileName),
      JSON.stringify({ data }, null, 2)
    );
  };

  await writeTable('F_sections.json', sections);
  await writeTable('G_passages.json', passages);
  await writeTable('C_orgworkflowsteps.json', orgWorkflowSteps);
  await writeTable('E_plans.json', [
    {
      type: 'plans',
      id: PLAN_ID,
      attributes: {
        name: 'Ruth Audio',
        slug: 'ruth-audio',
        flat: false,
        sectionCount: sections.length,
        'date-created': '2025-01-01T00:00:00.000Z',
        'date-updated': '2025-01-01T00:00:00.000Z',
      },
      relationships: {
        project: { data: { type: 'project', id: 'project-export-1' } },
        sections: {
          data: sections.map((section) => ({
            type: 'section',
            id: section.id,
          })),
        },
      },
    },
  ]);

  const ingredients = {};
  for (const fileName of [
    'F_sections.json',
    'G_passages.json',
    'C_orgworkflowsteps.json',
    'E_plans.json',
  ]) {
    const rel = `${PROJECT_FOLDER}/data/${fileName}`;
    const abs = path.join(projectRoot, 'data', fileName);
    const size = fsSync.statSync(abs).size;
    ingredients[rel] = {
      checksum: { md5: '0'.repeat(32) },
      mimeType: 'application/json',
      size,
      scope,
    };
  }

  await fs.writeFile(
    path.join(apmRoot, 'metadata.json'),
    JSON.stringify(
      {
        format: 'burrito',
        meta: {
          version: '0.3',
          category: 'scripture',
          generator: {
            softwareName: 'apm',
            softwareVersion: '1',
            userName: 't',
          },
          defaultLocale: 'en',
          dateCreated: '2025-01-01T00:00:00.000Z',
        },
        identification: { name: { en: 'ApmData Fixture' } },
        languages: [{ tag: 'und', name: { en: 'Unknown' } }],
        type: {
          flavorType: {
            name: 'scripture',
            flavor: { name: 'x-apmdata' },
            currentScope: scope,
          },
        },
        ingredients,
      },
      null,
      2
    )
  );
}

/**
 * ApmData burrito whose table files are not valid JSON (conversion should fall back).
 * @param {string} rootDir
 * @returns {Promise<void>}
 */
// async function writeMalformedApmDataBurrito(rootDir) {
//   const apmRoot = path.join(rootDir, 'apmdata');
//   const projectRoot = path.join(apmRoot, PROJECT_FOLDER);
//   const dataDir = path.join(projectRoot, 'data');
//   await fs.mkdir(dataDir, { recursive: true });

//   const scope = { [BOOK]: [] };
//   const tableFiles = [
//     'F_sections.json',
//     'G_passages.json',
//     'C_orgworkflowsteps.json',
//     'E_plans.json',
//   ];

//   for (const fileName of tableFiles) {
//     await fs.writeFile(path.join(dataDir, fileName), '{not valid json');
//   }

//   const ingredients = {};
//   for (const fileName of tableFiles) {
//     const rel = `${PROJECT_FOLDER}/data/${fileName}`;
//     const abs = path.join(projectRoot, 'data', fileName);
//     const size = fsSync.statSync(abs).size;
//     ingredients[rel] = {
//       checksum: { md5: '0'.repeat(32) },
//       mimeType: 'application/json',
//       size,
//       scope,
//     };
//   }

//   await fs.writeFile(
//     path.join(apmRoot, 'metadata.json'),
//     JSON.stringify(
//       {
//         format: 'burrito',
//         meta: {
//           version: '0.3',
//           category: 'scripture',
//           generator: {
//             softwareName: 'apm',
//             softwareVersion: '1',
//             userName: 't',
//           },
//           defaultLocale: 'en',
//           dateCreated: '2025-01-01T00:00:00.000Z',
//         },
//         identification: { name: { en: 'Malformed ApmData Fixture' } },
//         languages: [{ tag: 'und', name: { en: 'Unknown' } }],
//         type: {
//           flavorType: {
//             name: 'scripture',
//             flavor: { name: 'x-apmdata' },
//             currentScope: scope,
//           },
//         },
//         ingredients,
//       },
//       null,
//       2
//     )
//   );
// }

/**
 * @param {string} rootDir
 * @returns {Promise<void>}
 */
async function writeAudioBurrito(rootDir) {
  const audioRoot = path.join(rootDir, 'audio');
  const ingredientsDir = path.join(audioRoot, 'ingredients');
  await fs.mkdir(ingredientsDir, { recursive: true });
  const audioName = 'rut-1-5.wav';
  const audioPath = path.join(ingredientsDir, audioName);
  await fs.writeFile(audioPath, tinyWavBytes());

  const ingredients = {
    [`ingredients/${audioName}`]: {
      checksum: { md5: '0'.repeat(32) },
      mimeType: 'audio/wav',
      size: tinyWavBytes().length,
      scope: { [BOOK]: ['1:1-5'] },
    },
  };

  await fs.writeFile(
    path.join(audioRoot, 'metadata.json'),
    JSON.stringify(
      {
        format: 'burrito',
        meta: {
          version: '0.3',
          category: 'scripture',
          generator: {
            softwareName: 'apm',
            softwareVersion: '1',
            userName: 't',
          },
          defaultLocale: 'en',
          dateCreated: '2025-01-01T00:00:00.000Z',
        },
        identification: {
          name: { en: 'Audio Fixture' },
          abbreviation: { en: 'RUT' },
        },
        languages: [{ tag: 'und', name: { en: 'Unknown' } }],
        localizedNames: {
          'book-rut': { long: { en: 'Ruth' }, short: { en: 'Rut' } },
        },
        type: {
          flavorType: {
            name: 'scripture',
            flavor: { name: 'audioTranslation' },
            currentScope: { [BOOK]: [] },
          },
        },
        ingredients,
      },
      null,
      2
    )
  );
}

/**
 * @param {string} ptfPath
 * @param {string} tableFile
 * @returns {unknown}
 */
function readPtfTable(ptfPath, tableFile) {
  const zip = new AdmZip(ptfPath);
  const entry = zip.getEntry(`data/${tableFile}`);
  assert.ok(entry, `missing data/${tableFile} in ${ptfPath}`);
  return JSON.parse(entry.getData().toString('utf-8'));
}

/**
 * @param {number} orgWorkflowStepCount
 * @param {(ptfPath: string) => void | Promise<void>} run
 * @returns {Promise<void>}
 */
async function withFixture(orgWorkflowStepCount, run) {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'burrito-ptf-'));
  const outputDir = path.join(rootDir, 'out');
  await fs.mkdir(outputDir, { recursive: true });
  try {
    await writeAudioBurrito(rootDir);
    await writeApmDataBurrito(rootDir, orgWorkflowStepCount);
    await transformBurritoToPTF({
      input: rootDir,
      output: outputDir,
      book: BOOK,
      optionsJson: '{}',
      jsonResult: true,
    });
    const files = await fs.readdir(outputDir);
    const ptfFile = files.find((f) => f.endsWith('.ptf'));
    assert.ok(ptfFile, 'expected a .ptf file');
    const ptfPath = path.join(outputDir, ptfFile);
    await run(ptfPath);
  } finally {
    await fs.rm(rootDir, { recursive: true, force: true });
  }
}

test('burrito import uses org workflow steps from ApmData instead of the migration sample', async () => {
  const exportedStepCount = 12;
  await withFixture(exportedStepCount, (ptfPath) => {
    const table = readPtfTable(ptfPath, 'C_orgworkflowsteps.json');
    assert.equal(
      table.data.length,
      exportedStepCount,
      'org workflow step count should match ApmData export'
    );
    const names = table.data.map((step) => step.attributes?.name);
    assert.ok(
      names.includes('APMImportWF_01'),
      'expected exported workflow step names in PTF'
    );
    assert.ok(
      !names.includes('MarkVerses'),
      'should not use hardcoded sample org workflow steps when ApmData is present'
    );
  });
});

test('burrito import preserves empty sections from ApmData', async () => {
  await withFixture(12, (ptfPath) => {
    const table = readPtfTable(ptfPath, 'F_sections.json');
    assert.equal(table.data.length, 3, 'all exported sections should import');
    const names = table.data.map((section) => section.attributes?.name);
    assert.ok(names.includes('Empty Publishing Row A'));
    assert.ok(names.includes('Empty Publishing Row B'));
    assert.ok(names.includes('Audio Section'));
  });
});

test('burrito import preserves publishing rows from ApmData', async () => {
  await withFixture(12, (ptfPath) => {
    const table = readPtfTable(ptfPath, 'G_passages.json');
    const references = table.data.map(
      (passage) => passage.attributes?.reference
    );
    assert.ok(references.includes('Movement 01'), 'movement publishing row');
    assert.ok(references.includes('1'), 'chapter number publishing row');
    assert.ok(references.includes('Note 1'), 'note publishing row');
    assert.ok(references.includes('1:1-5'), 'audio passage row');
  });
});

const LUK_BOOK = 'LUK';

/**
 * USFM modeled on TT-7306 Luke 1:1-14 source-project transcription layout.
 * @returns {string}
 */
function lukeChapter1Usfm() {
  return [
    '\\id LUK',
    '\\c 1',
    '\\p',
    '\\v 1 To Theophilus: Many have tried to give a history of the things that happened among us.',
    '\\v 2 They have written the same things that we learned from others the people who saw those things from the beginning and served God by telling people his message.',
    '\\v 3 I myself studied everything carefully from the beginning, your Excellency. I thought I should write it out for you. So I put it in order in a book.',
    '\\v 4 I write these things so that you can know that what you have been taught is true.',
    '\\v 5',
    '\\v 6',
    '\\v 7',
    '\\v 8',
    '\\v 9',
    '\\v 10',
    '\\v 11',
    '\\v 12',
    '\\v 13',
    '\\v 14',
  ].join('\n');
}

/**
 * @param {string} rootDir
 */
async function writeLukeTextBurrito(rootDir) {
  const textRoot = path.join(rootDir, 'text');
  await fs.mkdir(textRoot, { recursive: true });
  const usfmName = 'LUKv1.usfm';
  const usfmContent = lukeChapter1Usfm();
  await fs.writeFile(path.join(textRoot, usfmName), usfmContent);

  const ingredients = {
    [usfmName]: {
      checksum: { md5: '0'.repeat(32) },
      mimeType: 'text/usfm',
      size: Buffer.byteLength(usfmContent, 'utf-8'),
      scope: { [LUK_BOOK]: ['1'] },
    },
  };

  await fs.writeFile(
    path.join(textRoot, 'metadata.json'),
    JSON.stringify(
      {
        format: 'burrito',
        meta: {
          version: '0.3',
          category: 'scripture',
          generator: {
            softwareName: 'apm',
            softwareVersion: '1',
            userName: 't',
          },
          defaultLocale: 'en',
          dateCreated: '2025-01-01T00:00:00.000Z',
        },
        identification: {
          name: { en: 'Luke Text' },
          abbreviation: { en: 'LUK' },
        },
        languages: [{ tag: 'und', name: { en: 'Unknown' } }],
        type: {
          flavorType: {
            name: 'scripture',
            flavor: { name: 'textTranslation' },
            currentScope: { [LUK_BOOK]: ['1'] },
          },
        },
        ingredients,
      },
      null,
      2
    )
  );
}

/**
 * @param {string} rootDir
 */
async function writeLukeAudioBurrito(rootDir) {
  const audioRoot = path.join(rootDir, 'audio');
  const ingredientsDir = path.join(audioRoot, 'ingredients');
  await fs.mkdir(ingredientsDir, { recursive: true });
  const audioName = 'luk-1-14.wav';
  const audioPath = path.join(ingredientsDir, audioName);
  await fs.writeFile(audioPath, tinyWavBytes());

  const ingredients = {
    [`ingredients/${audioName}`]: {
      checksum: { md5: '0'.repeat(32) },
      mimeType: 'audio/wav',
      size: tinyWavBytes().length,
      scope: { [LUK_BOOK]: ['1:1-14'] },
    },
  };

  await fs.writeFile(
    path.join(audioRoot, 'metadata.json'),
    JSON.stringify(
      {
        format: 'burrito',
        meta: {
          version: '0.3',
          category: 'scripture',
          generator: {
            softwareName: 'apm',
            softwareVersion: '1',
            userName: 't',
          },
          defaultLocale: 'en',
          dateCreated: '2025-01-01T00:00:00.000Z',
        },
        identification: {
          name: { en: 'Luke Audio' },
          abbreviation: { en: 'LUK' },
        },
        languages: [{ tag: 'und', name: { en: 'Unknown' } }],
        localizedNames: {
          'book-luk': { long: { en: 'Luke' }, short: { en: 'Luk' } },
        },
        type: {
          flavorType: {
            name: 'scripture',
            flavor: { name: 'audioTranslation' },
            currentScope: { [LUK_BOOK]: [] },
          },
        },
        ingredients,
      },
      null,
      2
    )
  );
}

/**
 * @param {(ptfPath: string) => void | Promise<void>} run
 */
async function withTranscriptionFixture(run) {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'burrito-ptf-'));
  const outputDir = path.join(rootDir, 'out');
  await fs.mkdir(outputDir, { recursive: true });
  try {
    await writeLukeAudioBurrito(rootDir);
    await writeLukeTextBurrito(rootDir);
    await transformBurritoToPTF({
      input: rootDir,
      output: outputDir,
      book: LUK_BOOK,
      optionsJson: JSON.stringify({
        include: { audio: true, transcription: true },
      }),
      jsonResult: true,
    });
    const files = await fs.readdir(outputDir);
    const ptfFile = files.find((f) => f.endsWith('.ptf'));
    assert.ok(ptfFile, 'expected a .ptf file');
    const table = readPtfTable(
      path.join(outputDir, ptfFile),
      'C_orgworkflowsteps.json'
    );
    const names = table.data.map((step) => step.attributes?.name);
    assert.ok(
      names.includes('MarkVerses'),
      'malformed ApmData should fall back to migration sample workflow steps'
    );
    assert.ok(ptfFile, 'expected a .ptf file');
    await run(path.join(outputDir, ptfFile));
  } finally {
    await fs.rm(rootDir, { recursive: true, force: true });
  }
}

test('TT-7306: burrito import preserves verse tags and line breaks in transcription', async () => {
  await withTranscriptionFixture((ptfPath) => {
    const table = readPtfTable(ptfPath, 'H_mediafiles.json');
    assert.ok(table.data.length >= 1, 'expected at least one mediafile');
    const transcription = table.data[0].attributes?.transcription ?? '';

    assert.match(
      transcription,
      /\\v\s+1\s+To Theophilus/,
      'verse markers should remain \\v tags, not plain numbers'
    );
    assert.match(
      transcription,
      /\\v\s+2\s+They have written/,
      'each verse should keep its \\v marker'
    );
    assert.ok(
      transcription.includes('\n'),
      'transcription should preserve line breaks between verses'
    );
    assert.doesNotMatch(
      transcription,
      /^1 To Theophilus/m,
      'should not strip \\v markers to bare verse numbers'
    );
  });
});

const LUKE_SECTION_BOOK = 'Luke';
const LUKE_SECTION_ALT = 'Luke Alternate Name';
const LUKE_SECTION_THEO = 'Luke wrote this book about Jesus for Theophilus';
const LUKE_SECTION_ANGEL = 'An angel said that John the Baptist would be born';

/**
 * Source-project plan from TT-7728: book and alt-book rows, a chapter-number
 * publishing row, and two scripture passages with their own titles.
 * @returns {{ sections: unknown[]; passages: unknown[] }}
 */
function buildLukePlanStructure() {
  const sectionBook = 'section-luke-book';
  const sectionAlt = 'section-luke-alt';
  const sectionTheo = 'section-luke-theo';
  const sectionAngel = 'section-luke-angel';
  const passageBook = 'passage-luke-book';
  const passageAlt = 'passage-luke-alt';
  const passageChnum = 'passage-luke-chnum';
  const passageTheo = 'passage-luke-theo';
  const passageAngel = 'passage-luke-angel';

  /**
   * @param {string} id
   * @param {number} sequencenum
   * @param {string} name
   * @param {string[]} passageIds
   */
  const section = (id, sequencenum, name, passageIds) => ({
    type: 'sections',
    id,
    attributes: {
      sequencenum,
      name,
      state: '',
      level: 3,
      published: false,
      'publish-to': '{}',
      'date-created': '2025-01-01T00:00:00.000Z',
      'date-updated': '2025-01-01T00:00:00.000Z',
    },
    relationships: {
      lastModifiedByUser: { data: { type: 'user', id: USER_ID } },
      plan: { data: { type: 'plan', id: PLAN_ID } },
      passages: {
        data: passageIds.map((passageId) => ({
          type: 'passage',
          id: passageId,
        })),
      },
      ...(id === sectionTheo
        ? {
            'title-mediafile': {
              data: { type: 'mediafiles', id: '4411' },
            },
            editor: { data: { type: 'users', id: USER_ID } },
          }
        : {}),
    },
  });

  /**
   * @param {string} id
   * @param {string} sectionId
   * @param {number} sequencenum
   * @param {string} reference
   * @param {string} title
   * @param {{ startChapter?: number; startVerse?: number; endChapter?: number; endVerse?: number }} [span]
   */
  const passage = (
    id,
    sectionId,
    sequencenum,
    reference,
    title,
    span = {}
  ) => ({
    type: 'passages',
    id,
    attributes: {
      sequencenum,
      book: LUK_BOOK,
      reference,
      title,
      state: 'noMedia',
      'start-chapter': span.startChapter ?? 0,
      'end-chapter': span.endChapter ?? 0,
      'start-verse': span.startVerse ?? 0,
      'end-verse': span.endVerse ?? 0,
      'date-created': '2025-01-01T00:00:00.000Z',
      'date-updated': '2025-01-01T00:00:00.000Z',
    },
    relationships: {
      lastModifiedByUser: { data: { type: 'user', id: USER_ID } },
      section: { data: { type: 'section', id: sectionId } },
      mediafiles: { data: [] },
      ...(id === passageTheo
        ? {
            'shared-resource': {
              data: { type: 'sharedresources', id: '2598' },
            },
          }
        : {}),
    },
  });

  const sections = [
    section(sectionBook, -4, LUKE_SECTION_BOOK, [passageBook]),
    section(sectionAlt, -3, LUKE_SECTION_ALT, [passageAlt]),
    section(sectionTheo, 1, LUKE_SECTION_THEO, [passageChnum, passageTheo]),
    section(sectionAngel, 2, LUKE_SECTION_ANGEL, [passageAngel]),
  ];
  const passages = [
    passage(passageBook, sectionBook, 1, 'BOOK', 'Book title'),
    passage(passageAlt, sectionAlt, 1, 'ALTBK', 'Alt book title'),
    passage(passageChnum, sectionTheo, 1, 'CHNUM|1', 'Chapter 1', {
      startChapter: 1,
      endChapter: 1,
    }),
    passage(passageTheo, sectionTheo, 2, '1:1-4', 'Theophilus intro', {
      startChapter: 1,
      startVerse: 1,
      endChapter: 1,
      endVerse: 4,
    }),
    passage(passageAngel, sectionAngel, 1, '1:5-7', 'John was born', {
      startChapter: 1,
      startVerse: 5,
      endChapter: 1,
      endVerse: 7,
    }),
  ];
  return { sections, passages };
}

/**
 * @param {string} rootDir
 * @returns {Promise<void>}
 */
async function writeLukeApmDataBurrito(rootDir, options = {}) {
  const apmRoot = path.join(rootDir, 'apmdata');
  const projectRoot = path.join(apmRoot, PROJECT_FOLDER);
  const dataDir = path.join(projectRoot, 'data');
  await fs.mkdir(dataDir, { recursive: true });

  const { sections, passages } = options.structure ?? buildLukePlanStructure();
  const orgWorkflowSteps = options.orgWorkflowSteps ?? buildOrgWorkflowSteps(1);
  const scope = { [LUK_BOOK]: [] };

  /**
   * @param {string} fileName
   * @param {unknown} data
   */
  const writeTable = async (fileName, data) => {
    await fs.writeFile(
      path.join(dataDir, fileName),
      JSON.stringify({ data }, null, 2)
    );
  };

  await writeTable('F_sections.json', sections);
  await writeTable('G_passages.json', passages);
  await writeTable('C_orgworkflowsteps.json', orgWorkflowSteps);
  await writeTable('E_plans.json', [
    {
      type: 'plans',
      id: PLAN_ID,
      attributes: {
        name: 'Luke Audio',
        slug: 'luke-audio',
        flat: false,
        sectionCount: sections.length,
        'date-created': '2025-01-01T00:00:00.000Z',
        'date-updated': '2025-01-01T00:00:00.000Z',
      },
      relationships: {
        project: { data: { type: 'project', id: 'project-export-1' } },
        sections: {
          data: sections.map((section) => ({
            type: 'section',
            id: section.id,
          })),
        },
      },
    },
  ]);

  const ingredients = {};
  for (const fileName of [
    'F_sections.json',
    'G_passages.json',
    'C_orgworkflowsteps.json',
    'E_plans.json',
  ]) {
    const rel = `${PROJECT_FOLDER}/data/${fileName}`;
    const abs = path.join(projectRoot, 'data', fileName);
    const size = fsSync.statSync(abs).size;
    ingredients[rel] = {
      checksum: { md5: '0'.repeat(32) },
      mimeType: 'application/json',
      size,
      scope,
    };
  }

  await fs.writeFile(
    path.join(apmRoot, 'metadata.json'),
    JSON.stringify(
      {
        format: 'burrito',
        meta: {
          version: '0.3',
          category: 'scripture',
          generator: {
            softwareName: 'apm',
            softwareVersion: '1',
            userName: 't',
          },
          defaultLocale: 'en',
          dateCreated: '2025-01-01T00:00:00.000Z',
        },
        identification: { name: { en: 'Luke ApmData' } },
        languages: [{ tag: 'und', name: { en: 'Unknown' } }],
        type: {
          flavorType: {
            name: 'scripture',
            flavor: { name: 'x-apmdata' },
            currentScope: scope,
          },
        },
        ingredients,
      },
      null,
      2
    )
  );
}

/**
 * Vernacular clips plus chapter-title and book-title audio, matching export scopes.
 * @param {string} rootDir
 * @returns {Promise<void>}
 */
async function writeLukeScopedAudioBurrito(
  rootDir,
  clips = [
    ['luk-1-1-4.wav', '1:1-4'],
    ['luk-1-5-7.wav', '1:5-7'],
    ['luk-chapter-1.wav', '1'],
    ['luk-book.wav', 'BOOK'],
  ]
) {
  const audioRoot = path.join(rootDir, 'audio');
  const ingredientsDir = path.join(audioRoot, 'ingredients');
  await fs.mkdir(ingredientsDir, { recursive: true });
  const ingredients = {};
  for (const [audioName] of clips) {
    await fs.writeFile(path.join(ingredientsDir, audioName), tinyWavBytes());
  }
  for (const [audioName, scopeRef] of clips) {
    ingredients[`ingredients/${audioName}`] = {
      checksum: { md5: '0'.repeat(32) },
      mimeType: 'audio/wav',
      size: tinyWavBytes().length,
      scope: { [LUK_BOOK]: [scopeRef] },
    };
  }

  await fs.writeFile(
    path.join(audioRoot, 'metadata.json'),
    JSON.stringify(
      {
        format: 'burrito',
        meta: {
          version: '0.3',
          category: 'scripture',
          generator: {
            softwareName: 'apm',
            softwareVersion: '1',
            userName: 't',
          },
          defaultLocale: 'en',
          dateCreated: '2025-01-01T00:00:00.000Z',
        },
        identification: {
          name: { en: 'Luke Audio' },
          abbreviation: { en: 'LUK' },
        },
        languages: [{ tag: 'und', name: { en: 'Unknown' } }],
        localizedNames: {
          'book-luk': { long: { en: 'Luke' }, short: { en: 'Luke' } },
        },
        type: {
          flavorType: {
            name: 'scripture',
            flavor: { name: 'audioTranslation' },
            currentScope: { [LUK_BOOK]: [] },
          },
        },
        ingredients,
      },
      null,
      2
    )
  );
}

/**
 * @param {(ptfPath: string) => void | Promise<void>} run
 */
async function withLukeSectionsFixture(run) {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'burrito-ptf-'));
  const outputDir = path.join(rootDir, 'out');
  await fs.mkdir(outputDir, { recursive: true });
  try {
    await writeLukeScopedAudioBurrito(rootDir);
    await writeLukeApmDataBurrito(rootDir);
    await transformBurritoToPTF({
      input: rootDir,
      output: outputDir,
      book: LUK_BOOK,
      optionsJson: '{}',
      jsonResult: true,
    });
    const files = await fs.readdir(outputDir);
    const ptfFile = files.find((f) => f.endsWith('.ptf'));
    assert.ok(ptfFile, 'expected a .ptf file');
    await run(path.join(outputDir, ptfFile));
  } finally {
    await fs.rm(rootDir, { recursive: true, force: true });
  }
}

test('TT-7728: burrito import keeps ApmData sections and passages when attaching audio', async () => {
  await withLukeSectionsFixture((ptfPath) => {
    const sections = readPtfTable(ptfPath, 'F_sections.json').data;
    const passages = readPtfTable(ptfPath, 'G_passages.json').data;
    const mediafiles = readPtfTable(ptfPath, 'H_mediafiles.json').data;

    assert.deepEqual(
      sections.map((section) => section.attributes?.name),
      [
        LUKE_SECTION_BOOK,
        LUKE_SECTION_ALT,
        LUKE_SECTION_THEO,
        LUKE_SECTION_ANGEL,
      ]
    );

    const expectedPassages = [
      { reference: 'BOOK', title: 'Book title', book: LUK_BOOK },
      { reference: 'ALTBK', title: 'Alt book title', book: LUK_BOOK },
      { reference: 'CHNUM|1', title: 'Chapter 1', book: LUK_BOOK },
      { reference: '1:1-4', title: 'Theophilus intro', book: LUK_BOOK },
      { reference: '1:5-7', title: 'John was born', book: LUK_BOOK },
    ];
    assert.equal(
      passages.length,
      expectedPassages.length,
      'audio scopes must not add passages'
    );
    for (const expected of expectedPassages) {
      const matches = passages.filter(
        (passage) => passage.attributes?.reference === expected.reference
      );
      assert.equal(
        matches.length,
        1,
        `expected one passage with reference ${expected.reference}`
      );
      assert.equal(matches[0].attributes?.title, expected.title);
      assert.equal(matches[0].attributes?.book, expected.book);
    }
    assert.ok(
      !passages.some(
        (passage) =>
          passage.attributes?.reference === '1' ||
          passage.attributes?.reference === ''
      ),
      'bare chapter or empty references are invalid scripture rows'
    );
    assert.ok(
      !passages.some((passage) =>
        String(passage.attributes?.title ?? '').startsWith('Luke ')
      ),
      'passage titles must stay the source descriptions, not book plus scope'
    );

    const theo = sections.find(
      (section) => section.attributes?.name === LUKE_SECTION_THEO
    );
    const angel = sections.find(
      (section) => section.attributes?.name === LUKE_SECTION_ANGEL
    );
    const theoPassage = passages.find(
      (passage) => passage.attributes?.reference === '1:1-4'
    );
    const angelPassage = passages.find(
      (passage) => passage.attributes?.reference === '1:5-7'
    );
    assert.equal(
      theoPassage.relationships?.section?.data?.id,
      theo.id,
      '1:1-4 stays on the Theophilus section'
    );
    assert.equal(
      theoPassage.relationships?.['shared-resource']?.data?.id ?? null,
      null,
      'passage must not keep a source sharedresource id'
    );
    assert.equal(
      theo.relationships?.['title-mediafile']?.data?.id ?? null,
      null,
      'section must not keep a source title mediafile id'
    );
    assert.equal(
      theo.relationships?.editor?.data?.id ?? null,
      null,
      'section must not keep a source editor id'
    );
    assert.equal(
      angelPassage.relationships?.section?.data?.id,
      angel.id,
      '1:5-7 stays on the angel section'
    );

    /**
     * @param {string} reference
     * @param {string} filenamePart
     */
    const assertMediaOnPassage = (reference, filenamePart) => {
      const passage = passages.find(
        (item) => item.attributes?.reference === reference
      );
      const linked = mediafiles.filter(
        (mediafile) =>
          mediafile.relationships?.passage?.data?.id === passage.id &&
          String(mediafile.attributes?.originalFile ?? '').includes(
            filenamePart
          )
      );
      assert.equal(
        linked.length,
        1,
        `expected ${filenamePart} on passage ${reference}`
      );
    };
    assertMediaOnPassage('1:1-4', 'luk_1_1_4');
    assertMediaOnPassage('1:5-7', 'luk_1_5_7');
    assertMediaOnPassage('CHNUM|1', 'luk_chapter_1');
    assertMediaOnPassage('BOOK', 'luk_book');
    assert.equal(mediafiles.length, 4, 'each audio clip attaches once');
  });
});

const LUKE_SECTION_SPAN = 'Luke 1:1-7 section';

/**
 * One section holds two scripture passages. Their aggregate reference is 1:1-7.
 * @returns {{ sections: unknown[]; passages: unknown[] }}
 */
function buildLukeSectionRecordingPlan() {
  const sectionSpan = 'section-luke-span';
  const passageIntro = 'passage-luke-intro';
  const passageAngel = 'passage-luke-angel-span';

  const sections = [
    {
      type: 'sections',
      id: sectionSpan,
      attributes: {
        sequencenum: 1,
        name: LUKE_SECTION_SPAN,
        state: '',
        level: 3,
        published: false,
        'publish-to': '{}',
        'date-created': '2025-01-01T00:00:00.000Z',
        'date-updated': '2025-01-01T00:00:00.000Z',
      },
      relationships: {
        lastModifiedByUser: { data: { type: 'user', id: USER_ID } },
        plan: { data: { type: 'plan', id: PLAN_ID } },
        passages: {
          data: [
            { type: 'passage', id: passageIntro },
            { type: 'passage', id: passageAngel },
          ],
        },
      },
    },
  ];

  /**
   * @param {string} id
   * @param {number} sequencenum
   * @param {string} reference
   * @param {string} title
   * @param {{ startChapter: number; startVerse: number; endChapter: number; endVerse: number }} span
   */
  const passage = (id, sequencenum, reference, title, span) => ({
    type: 'passages',
    id,
    attributes: {
      sequencenum,
      book: LUK_BOOK,
      reference,
      title,
      state: 'noMedia',
      'start-chapter': span.startChapter,
      'end-chapter': span.endChapter,
      'start-verse': span.startVerse,
      'end-verse': span.endVerse,
      'date-created': '2025-01-01T00:00:00.000Z',
      'date-updated': '2025-01-01T00:00:00.000Z',
    },
    relationships: {
      lastModifiedByUser: { data: { type: 'user', id: USER_ID } },
      section: { data: { type: 'section', id: sectionSpan } },
      mediafiles: { data: [] },
    },
  });

  const passages = [
    passage(passageIntro, 1, '1:1-4', 'Theophilus intro', {
      startChapter: 1,
      startVerse: 1,
      endChapter: 1,
      endVerse: 4,
    }),
    passage(passageAngel, 2, '1:5-7', 'John was born', {
      startChapter: 1,
      startVerse: 5,
      endChapter: 1,
      endVerse: 7,
    }),
  ];
  return { sections, passages };
}

/**
 * @param {{
 *   clips?: [string, string][];
 *   structure?: { sections: unknown[]; passages: unknown[] };
 *   orgWorkflowSteps?: unknown[];
 *   verseCatalog?: string;
 * }} [options]
 * @param {(ptfPath: string) => void | Promise<void>} run
 */
async function withLukeAudioPlan(options, run) {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'burrito-ptf-'));
  const outputDir = path.join(rootDir, 'out');
  await fs.mkdir(outputDir, { recursive: true });
  const catalogPath = path.join(rootDir, 'eng.vrs');
  try {
    if (options.verseCatalog) {
      await fs.writeFile(catalogPath, options.verseCatalog);
    }
    await writeLukeScopedAudioBurrito(rootDir, options.clips);
    await writeLukeApmDataBurrito(rootDir, {
      structure: options.structure,
      orgWorkflowSteps: options.orgWorkflowSteps,
    });
    await transformBurritoToPTF({
      input: rootDir,
      output: outputDir,
      book: LUK_BOOK,
      optionsJson: '{}',
      jsonResult: true,
      verseCatalogPath: options.verseCatalog ? catalogPath : undefined,
    });
    const files = await fs.readdir(outputDir);
    const ptfFile = files.find((f) => f.endsWith('.ptf'));
    assert.ok(ptfFile, 'expected a .ptf file');
    await run(path.join(outputDir, ptfFile));
  } finally {
    await fs.rm(rootDir, { recursive: true, force: true });
  }
}

test('chapter-number audio stays on the CHNUM passage when verse counts load', async () => {
  await withLukeAudioPlan({ verseCatalog: 'LUK 1:80\n' }, (ptfPath) => {
    const passages = readPtfTable(ptfPath, 'G_passages.json').data;
    const mediafiles = readPtfTable(ptfPath, 'H_mediafiles.json').data;
    const chnum = passages.find(
      (passage) => passage.attributes?.reference === 'CHNUM|1'
    );
    const scripture = passages.find(
      (passage) => passage.attributes?.reference === '1:1-4'
    );
    assert.ok(chnum, 'ApmData chapter-number row is kept');
    assert.equal(
      passages.length,
      5,
      'expanded chapter scope must not add a 1:1-80 passage'
    );
    const chapterMedia = mediafiles.filter((mediafile) =>
      String(mediafile.attributes?.originalFile ?? '').includes('luk_chapter_1')
    );
    assert.equal(chapterMedia.length, 1, 'chapter-number audio is imported');
    assert.equal(
      chapterMedia[0].relationships?.passage?.data?.id,
      chnum.id,
      'chapter-number audio attaches to CHNUM|1, not the expanded verse range'
    );
    assert.notEqual(
      chapterMedia[0].relationships?.passage?.data?.id,
      scripture.id
    );
    const zip = new AdmZip(ptfPath);
    assert.ok(
      zip.getEntry(`media/${chapterMedia[0].attributes.originalFile}`),
      'chapter-number audio file is in the media directory'
    );
  });
});

test('section recording that spans several passages is kept as a section resource', async () => {
  const orgWorkflowSteps = buildOrgWorkflowSteps(1);
  orgWorkflowSteps.push({
    type: 'orgworkflowsteps',
    id: 'wf-export-resource',
    attributes: {
      process: 'resource',
      name: 'Resources',
      sequencenum: 2,
      tool: '{"tool":"resource"}',
      permissions: '{}',
      'date-created': '2025-01-01T00:00:00.000Z',
      'date-updated': '2025-01-01T00:00:00.000Z',
    },
    relationships: {
      lastModifiedByUser: { data: { type: 'user', id: USER_ID } },
      organization: { data: { type: 'organization', id: ORG_ID } },
    },
  });

  await withLukeAudioPlan(
    {
      clips: [
        ['luk-1-1-4.wav', '1:1-4'],
        ['luk-1-5-7.wav', '1:5-7'],
        ['luk-section-1-1-7.wav', '1:1-7'],
      ],
      structure: buildLukeSectionRecordingPlan(),
      orgWorkflowSteps,
    },
    (ptfPath) => {
      const sections = readPtfTable(ptfPath, 'F_sections.json').data;
      const passages = readPtfTable(ptfPath, 'G_passages.json').data;
      const mediafiles = readPtfTable(ptfPath, 'H_mediafiles.json').data;
      const sectionResources = readPtfTable(
        ptfPath,
        'I_sectionresources.json'
      ).data;
      const spanSection = sections.find(
        (section) => section.attributes?.name === LUKE_SECTION_SPAN
      );

      assert.equal(
        passages.length,
        2,
        'a section recording must not invent a 1:1-7 scripture passage'
      );
      assert.ok(
        !passages.some((passage) => passage.attributes?.reference === '1:1-7')
      );

      const sectionMedia = mediafiles.filter((mediafile) =>
        String(mediafile.attributes?.originalFile ?? '').includes(
          'luk_section_1_1_7'
        )
      );
      assert.equal(sectionMedia.length, 1, 'section recording is imported');
      assert.equal(
        sectionMedia[0].relationships?.passage?.data ?? null,
        null,
        'section recording is not attached to one scripture passage'
      );

      const intro = passages.find(
        (passage) => passage.attributes?.reference === '1:1-4'
      );
      const angel = passages.find(
        (passage) => passage.attributes?.reference === '1:5-7'
      );
      assert.equal(
        mediafiles
          .find(
            (mediafile) =>
              mediafile.relationships?.passage?.data?.id === intro.id
          )
          ?.attributes?.originalFile.includes('luk_1_1_4'),
        true
      );
      assert.equal(
        mediafiles
          .find(
            (mediafile) =>
              mediafile.relationships?.passage?.data?.id === angel.id
          )
          ?.attributes?.originalFile.includes('luk_1_5_7'),
        true
      );

      assert.equal(sectionResources.length, 1);
      assert.equal(
        sectionResources[0].relationships?.section?.data?.id,
        spanSection.id
      );
      assert.equal(
        sectionResources[0].relationships?.mediafile?.data?.id,
        sectionMedia[0].id
      );
      assert.equal(
        sectionResources[0].relationships?.passage?.data ?? null,
        null
      );

      const zip = new AdmZip(ptfPath);
      assert.ok(
        zip.getEntry(`media/${sectionMedia[0].attributes.originalFile}`),
        'section recording file is in the media directory'
      );
    }
  );
});

const OTHER_ORG_ID = 'org-other-team';

/**
 * Add a resources burrito and its ApmData tables to a Luke fixture.
 * @param {string} rootDir
 * @param {{ legacyFlavor: boolean }} options
 */
async function addLukeResources(rootDir, { legacyFlavor }) {
  const { passages } = buildLukePlanStructure();
  const theo = passages.find((p) => p.attributes.reference === '1:1-4');
  const angel = passages.find((p) => p.attributes.reference === '1:5-7');
  const ref = (type, id) => ({ data: id ? { type, id } : null });
  const resourceStep = (id, orgId) => ({
    type: 'orgworkflowsteps',
    id,
    attributes: {
      process: 'OBT',
      name: 'Internalize',
      sequencenum: 1,
      tool: '{"tool":"resource"}',
    },
    relationships: { organization: ref('organizations', orgId) },
  });
  const media = (id, attributes, rels = {}) => ({
    type: 'mediafiles',
    id,
    attributes: { 'version-number': 1, ...attributes },
    relationships: {
      'artifact-type': ref('artifacttypes', rels.type ?? 'type-resource'),
      'artifact-category': ref('artifactcategories', rels.category),
      'source-media': ref('mediafiles', rels.source),
      'org-workflow-step': ref('orgworkflowsteps', rels.step),
    },
  });
  const resource = (id, sectionId, passageId, mediaId) => ({
    type: 'sectionresources',
    id,
    attributes: { 'sequence-num': 1, description: id },
    relationships: {
      section: ref('sections', sectionId),
      passage: ref('passages', passageId),
      mediafile: ref('mediafiles', mediaId),
      'org-workflow-step': ref('orgworkflowsteps', 'step-team'),
    },
  });
  const theoSection = theo.relationships.section.data.id;
  const angelSection = angel.relationships.section.data.id;
  const dataDir = path.join(rootDir, 'apmdata', PROJECT_FOLDER, 'data');
  const tables = {
    'C_orgworkflowsteps.json': [
      resourceStep('step-team', ORG_ID),
      resourceStep('step-other', OTHER_ORG_ID),
    ],
    'D_projects.json': [
      {
        type: 'projects',
        id: 'project-export-1',
        attributes: {},
        relationships: { organization: ref('organizations', ORG_ID) },
      },
    ],
    'C_artifacttypes.json': [
      'resource',
      'sharedresource',
      'projectresource',
    ].map((typename) => ({
      type: 'artifacttypes',
      id: `type-${typename}`,
      attributes: { typename },
    })),
    'C_artifactcategorys.json': ['scripture', 'Team category'].map(
      (categoryname) => ({
        type: 'artifactcategories',
        id: `category-${categoryname}`,
        attributes: { categoryname, resource: true },
      })
    ),
    'H_mediafiles.json': [
      media(
        'm-audio',
        { 'content-type': 'audio/ogg', 'original-file': 'a.ogg' },
        { category: 'category-Team category', step: 'step-team' }
      ),
      media('m-text', {
        'content-type': 'text/markdown',
        'original-file': '# Aaron',
      }),
      media(
        'm-shared',
        {
          'content-type': 'audio/ogg',
          'original-file': 's.ogg',
          'resource-passage-id': 99,
        },
        { type: 'type-sharedresource', category: 'category-scripture' }
      ),
      media(
        'm-source',
        { 'content-type': 'audio/mp3', 'original-file': 'chapter.mp3' },
        { type: 'type-projectresource' }
      ),
      media(
        'm-clip',
        { 'content-type': 'audio/mp3', 'original-file': 'chapter.mp3' },
        { source: 'm-source' }
      ),
      media('m-nofile', {
        'content-type': 'image/jpg',
        'original-file': 'x.jpg',
      }),
    ],
    'I_sectionresources.json': [
      resource('audio', theoSection, theo.id, 'm-audio'),
      resource('text', theoSection, null, 'm-text'),
      resource('shared', theoSection, null, 'm-shared'),
      resource('clip', angelSection, angel.id, 'm-clip'),
      resource('nofile', angelSection, null, 'm-nofile'),
      resource('other project', 'section-elsewhere', null, 'm-audio'),
    ],
  };
  for (const [name, data] of Object.entries(tables)) {
    await fs.writeFile(path.join(dataDir, name), JSON.stringify({ data }));
  }

  const resourcesRoot = path.join(rootDir, 'resources');
  await fs.mkdir(resourcesRoot, { recursive: true });
  const ingredients = {};
  for (const [file, id, scopeRef] of [
    ['audio.mp3', 'm-audio', '1:1-4'],
    ['shared.mp3', 'm-shared', '1:1-4'],
    ['chapter.mp3', 'm-source', '1'],
  ]) {
    await fs.writeFile(path.join(resourcesRoot, file), file);
    ingredients[file] = {
      mimeType: 'audio/mpeg',
      scope: { [LUK_BOOK]: [scopeRef] },
      properties: { [legacyFlavor ? 'apmId' : 'x-apmId']: id },
    };
  }
  await fs.writeFile(
    path.join(resourcesRoot, 'metadata.json'),
    JSON.stringify({
      format: 'burrito',
      identification: {
        name: { en: 'Luke Audio' },
        abbreviation: { en: 'LUK' },
      },
      type: {
        flavorType: legacyFlavor
          ? { name: 'x-resources', flavor: { name: 'audioTranslation' } }
          : { name: 'scripture', flavor: { name: 'x-resources' } },
      },
      ingredients,
    })
  );
}

async function withLukeResources(
  { legacyFlavor, include = {}, chapters, prepare, expectPtf = true },
  run
) {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'burrito-ptf-'));
  const outputDir = path.join(rootDir, 'out');
  await fs.mkdir(outputDir, { recursive: true });
  try {
    await writeLukeScopedAudioBurrito(rootDir);
    await writeLukeApmDataBurrito(rootDir);
    await addLukeResources(rootDir, { legacyFlavor });
    await prepare?.(rootDir);
    await transformBurritoToPTF({
      input: rootDir,
      output: outputDir,
      book: LUK_BOOK,
      optionsJson: JSON.stringify({ include, chapters }),
      jsonResult: true,
    });
    const ptfFile = (await fs.readdir(outputDir)).find((f) =>
      f.endsWith('.ptf')
    );
    if (!expectPtf) {
      assert.equal(ptfFile, undefined, 'expected no .ptf file');
      return;
    }
    assert.ok(ptfFile, 'expected a .ptf file');
    await run(path.join(outputDir, ptfFile));
  } finally {
    await fs.rm(rootDir, { recursive: true, force: true });
  }
}

for (const legacyFlavor of [true, false]) {
  const exportAge = legacyFlavor ? 'older' : 'current';
  test(`TT-7277: Internalize resources are imported from ${exportAge} exports`, async () => {
    await withLukeResources({ legacyFlavor }, (ptfPath) => {
      const table = (name) => readPtfTable(ptfPath, `${name}.json`).data;
      const mediafiles = table('H_mediafiles');
      const passages = table('G_passages');
      const steps = table('C_orgworkflowsteps');
      const types = table('C_artifacttypes');
      const categories = table('C_artifactcategorys');
      const resources = new Map(
        table('I_sectionresources').map((r) => [r.attributes.description, r])
      );
      const relId = (record, name) =>
        record.relationships?.[name]?.data?.id ?? null;
      const mediaOf = (name) =>
        mediafiles.find(
          (m) => m.id === relId(resources.get(name), 'mediafile')
        );
      const passageRef = (name) =>
        passages.find((p) => p.id === relId(resources.get(name), 'passage'))
          ?.attributes.reference;
      const typeOf = (m) =>
        types.find((t) => t.id === relId(m, 'artifactType'))?.attributes
          .typename;
      const categoryOf = (m) =>
        categories.find((c) => c.id === relId(m, 'artifactCategory'))
          ?.attributes.categoryname;

      assert.deepEqual([...resources.keys()].sort(), [
        'audio',
        'clip',
        'shared',
        'text',
      ]);
      assert.equal(passageRef('audio'), '1:1-4');
      assert.equal(passageRef('clip'), '1:5-7');
      assert.equal(relId(resources.get('text'), 'passage'), null);

      const zip = new AdmZip(ptfPath);
      const bytesOf = (m) =>
        zip.getEntry(m.attributes['audio-url']).getData().toString();
      assert.equal(bytesOf(mediaOf('audio')), 'audio.mp3');
      assert.equal(bytesOf(mediaOf('clip')), 'chapter.mp3');
      assert.equal(mediaOf('audio').attributes['content-type'], 'audio/mpeg');
      assert.equal(mediaOf('text').attributes['original-file'], '# Aaron');
      assert.equal(mediaOf('text').attributes['audio-url'], null);

      assert.equal(typeOf(mediaOf('shared')), 'resource');
      assert.equal(mediaOf('shared').attributes['resource-passage-id'], null);
      assert.equal(categoryOf(mediaOf('shared')), 'scripture');
      assert.equal(categoryOf(mediaOf('audio')), 'Team category');
      assert.equal(
        mediafiles.find((m) => m.id === relId(mediaOf('clip'), 'sourceMedia'))
          ?.attributes['original-file'],
        'chapter.mp3'
      );

      assert.equal(steps.length, 1, "other teams' steps are not imported");
      assert.equal(
        relId(resources.get('audio'), 'orgWorkflowStep'),
        steps[0].id
      );

      assert.equal(relId(mediaOf('audio'), 'orgWorkflowStep'), steps[0].id);

      const ids = new Set(
        zip
          .getEntries()
          .filter((e) => e.entryName.startsWith('data/'))
          .flatMap((e) => JSON.parse(e.getData().toString()).data)
          .map((record) => record.id)
      );
      const strays = [...mediafiles, ...resources.values()].flatMap((record) =>
        Object.entries(record.relationships)
          .filter(([, rel]) => rel.data && !ids.has(rel.data.id))
          .map(([name]) => `${record.type}.${name}`)
      );
      assert.deepEqual(strays, [], 'every relationship points into the PTF');

      const vernacular = mediafiles.filter((m) => relId(m, 'passage'));
      assert.ok(vernacular.length > 0, 'passage recordings are still imported');
      assert.ok(
        vernacular.every((m) => /luk_/.test(m.attributes['audio-url'])),
        'resource audio is not imported as a passage recording'
      );
    });
  });
}

test('TT-7277: resources are left out when they are not selected', async () => {
  await withLukeResources(
    { legacyFlavor: false, include: { resources: false } },
    (ptfPath) => {
      const zip = new AdmZip(ptfPath);
      assert.equal(zip.getEntry('data/I_sectionresources.json'), null);
    }
  );
});

/**
 * @param {string} rootDir
 * @param {string} relPath
 * @param {(json: any) => void} change
 */
async function editJson(rootDir, relPath, change) {
  const file = path.join(rootDir, relPath);
  const json = JSON.parse(await fs.readFile(file, 'utf-8'));
  change(json);
  await fs.writeFile(file, JSON.stringify(json));
}

/** Rename an ingredient of one of the fixture burritos, and its file. */
async function renameIngredient(rootDir, burrito, from, to) {
  await fs.rename(
    path.join(rootDir, burrito, from),
    path.join(rootDir, burrito, to)
  );
  await editJson(rootDir, `${burrito}/metadata.json`, (metadata) => {
    metadata.ingredients[to] = metadata.ingredients[from];
    delete metadata.ingredients[from];
  });
}

const tableData = (ptfPath, name) => readPtfTable(ptfPath, `${name}.json`).data;
const relIdOf = (record, name) =>
  record?.relationships?.[name]?.data?.id ?? null;

/** Passage recordings keep their own audio, not a resource's. */
function assertRecordingsKept(ptfPath) {
  const zip = new AdmZip(ptfPath);
  const recordings = tableData(ptfPath, 'H_mediafiles').filter(
    (m) => relIdOf(m, 'passage') && !relIdOf(m, 'sourceMedia')
  );
  assert.ok(recordings.length > 0);
  for (const media of recordings) {
    const bytes = zip.getEntry(media.attributes['audio-url'])?.getData();
    assert.equal(
      bytes?.subarray(0, 4).toString(),
      'RIFF',
      media.attributes['audio-url']
    );
  }
}

function resourceBytes(ptfPath, description) {
  const resource = tableData(ptfPath, 'I_sectionresources').find(
    (r) => r.attributes.description === description
  );
  const media = tableData(ptfPath, 'H_mediafiles').find(
    (m) => m.id === relIdOf(resource, 'mediafile')
  );
  return new AdmZip(ptfPath)
    .getEntry(media.attributes['audio-url'])
    ?.getData()
    .toString();
}

test('TT-7277: resource files whose names differ only in other scripts are all kept', async () => {
  await withLukeResources(
    {
      legacyFlavor: false,
      prepare: async (rootDir) => {
        await renameIngredient(rootDir, 'resources', 'audio.mp3', 'Аудио.mp3');
        await renameIngredient(rootDir, 'resources', 'shared.mp3', 'Общий.mp3');
      },
    },
    (ptfPath) => {
      assert.equal(resourceBytes(ptfPath, 'audio'), 'audio.mp3');
      assert.equal(resourceBytes(ptfPath, 'shared'), 'shared.mp3');
      assertRecordingsKept(ptfPath);
    }
  );
});

test('TT-7277: a resource file is not written over passage audio', async () => {
  await withLukeResources(
    {
      legacyFlavor: false,
      prepare: async (rootDir) => {
        // Both flatten to resources_audio.mp3 in the PTF.
        await renameIngredient(
          rootDir,
          'audio',
          'ingredients/luk-1-1-4.wav',
          'resources_audio.mp3'
        );
      },
    },
    (ptfPath) => {
      assert.equal(resourceBytes(ptfPath, 'audio'), 'audio.mp3');
      assertRecordingsKept(ptfPath);
    }
  );
});

const dataDir = `apmdata/${PROJECT_FOLDER}/data`;

/** Adds a chapter 2 section, passage and section resource to the Luke fixture. */
async function addLukeChapter2(rootDir) {
  await editJson(rootDir, `${dataDir}/F_sections.json`, (json) => {
    json.data.push({
      type: 'sections',
      id: 'section-luke-ch2',
      attributes: { sequencenum: 3, name: 'Chapter 2', level: 3 },
      relationships: {
        plan: { data: { type: 'plan', id: PLAN_ID } },
        passages: {
          data: [{ type: 'passage', id: 'passage-luke-ch2' }],
        },
      },
    });
  });
  await editJson(rootDir, `${dataDir}/G_passages.json`, (json) => {
    json.data.push({
      type: 'passages',
      id: 'passage-luke-ch2',
      attributes: {
        sequencenum: 1,
        book: LUK_BOOK,
        reference: '2:1-7',
        'start-chapter': 2,
        'start-verse': 1,
        'end-chapter': 2,
        'end-verse': 7,
      },
      relationships: {
        section: { data: { type: 'section', id: 'section-luke-ch2' } },
      },
    });
  });
  await editJson(rootDir, `${dataDir}/I_sectionresources.json`, (json) => {
    json.data.push({
      type: 'sectionresources',
      id: 'ch2',
      attributes: { 'sequence-num': 1, description: 'ch2' },
      relationships: {
        section: {
          data: { type: 'sections', id: 'section-luke-ch2' },
        },
        mediafile: { data: { type: 'mediafiles', id: 'm-text' } },
      },
    });
  });
}

const descriptions = (ptfPath) =>
  tableData(ptfPath, 'I_sectionresources')
    .map((r) => r.attributes.description)
    .sort();
const sectionNames = (ptfPath) =>
  tableData(ptfPath, 'F_sections').map((s) => s.attributes.name);

test('TT-7277: only the chosen chapters’ sections and resources are imported', async () => {
  await withLukeResources(
    { legacyFlavor: false, chapters: ['1'], prepare: addLukeChapter2 },
    (ptfPath) => {
      assert.deepEqual(descriptions(ptfPath), [
        'audio',
        'clip',
        'shared',
        'text',
      ]);
      assert.ok(!sectionNames(ptfPath).includes('Chapter 2'));
      assert.ok(
        !tableData(ptfPath, 'G_passages').some(
          (p) => p.attributes.reference === '2:1-7'
        )
      );
    }
  );
  await withLukeResources(
    {
      legacyFlavor: false,
      chapters: ['2'],
      include: { audio: false, transcription: false, resources: true },
      prepare: addLukeChapter2,
    },
    (ptfPath) => {
      assert.deepEqual(descriptions(ptfPath), ['ch2']);
      const names = sectionNames(ptfPath);
      assert.ok(names.includes('Chapter 2'));
      assert.ok(names.includes(LUKE_SECTION_BOOK), 'book title section stays');
      assert.ok(!names.includes(LUKE_SECTION_THEO));
      assert.ok(!names.includes(LUKE_SECTION_ANGEL));
    }
  );
});

test('TT-7277: a section spanning chapters keeps only the chosen chapter’s passages and resources', async () => {
  await withLukeResources(
    {
      legacyFlavor: false,
      chapters: ['2'],
      include: { audio: false, transcription: false, resources: true },
      prepare: async (rootDir) => {
        await addLukeChapter2(rootDir);
        // Move the chapter 2 passage into the 1:5-7 section.
        await editJson(rootDir, `${dataDir}/G_passages.json`, (json) => {
          const ch2 = json.data.find((p) => p.id === 'passage-luke-ch2');
          ch2.relationships.section.data.id = 'section-luke-angel';
        });
        await editJson(rootDir, `${dataDir}/F_sections.json`, (json) => {
          json.data = json.data.filter((s) => s.id !== 'section-luke-ch2');
          json.data
            .find((s) => s.id === 'section-luke-angel')
            .relationships.passages.data.push({
              type: 'passage',
              id: 'passage-luke-ch2',
            });
        });
        await editJson(
          rootDir,
          `${dataDir}/I_sectionresources.json`,
          (json) => {
            json.data.find(
              (r) => r.id === 'ch2'
            ).relationships.section.data.id = 'section-luke-angel';
          }
        );
      },
    },
    (ptfPath) => {
      const references = tableData(ptfPath, 'G_passages').map(
        (p) => p.attributes.reference
      );
      assert.ok(references.includes('2:1-7'));
      assert.ok(!references.includes('1:5-7'));
      // 'clip' belongs to the 1:5-7 passage, so it goes with it.
      assert.deepEqual(descriptions(ptfPath), ['ch2']);
      const section = tableData(ptfPath, 'F_sections').find(
        (s) => s.attributes.name === LUKE_SECTION_ANGEL
      );
      assert.equal(section.relationships.passages.data.length, 1);
    }
  );
});

test('TT-7277: no PTF is made when no section is in the chosen chapters', async () => {
  await withLukeResources(
    {
      legacyFlavor: false,
      chapters: ['2'],
      include: { audio: false, transcription: false, resources: true },
      expectPtf: false,
    },
    () => {}
  );
});

for (const chapters of [undefined, ['1']]) {
  test(`TT-7277: resources import without the passage audio (chapters ${JSON.stringify(chapters)})`, async () => {
    await withLukeResources(
      {
        legacyFlavor: false,
        chapters,
        include: { audio: false, transcription: false, resources: true },
      },
      (ptfPath) => {
        assert.deepEqual(
          tableData(ptfPath, 'I_sectionresources')
            .map((r) => r.attributes.description)
            .sort(),
          ['audio', 'clip', 'shared', 'text']
        );
        const recordings = tableData(ptfPath, 'H_mediafiles').filter(
          (m) => relIdOf(m, 'passage') && !relIdOf(m, 'sourceMedia')
        );
        assert.deepEqual(recordings, [], 'no passage recordings');
      }
    );
  });
}
