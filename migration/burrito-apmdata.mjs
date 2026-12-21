/**
 * Load and remap ApmData burrito PTF JSON for burrito-to-ptf import.
 */

const APM_DATA_TABLE_FILES = {
  sections: 'F_sections.json',
  passages: 'G_passages.json',
  orgWorkflowSteps: 'C_orgworkflowsteps.json',
  plans: 'E_plans.json',
  projects: 'D_projects.json',
  mediafiles: 'H_mediafiles.json',
  sectionResources: 'I_sectionresources.json',
  artifactTypes: 'C_artifacttypes.json',
  artifactCategories: 'C_artifactcategorys.json',
};

/**
 * @param {string} entryName
 * @returns {string}
 */
function normalizeEntryPath(entryName) {
  return String(entryName ?? '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');
}

/**
 * @param {import('./05-burrito-to-ptf.js').BurritoVirtualEntry[]} entries
 * @param {string} relativePath
 * @returns {Buffer | null}
 */
function readEntryBytes(entries, relativePath) {
  const target = normalizeEntryPath(relativePath);
  const direct = entries.find(
    (entry) =>
      !entry.isDirectory && normalizeEntryPath(entry.entryName) === target
  );
  if (direct) {
    return direct.getData();
  }
  const suffix = entries.find(
    (entry) =>
      !entry.isDirectory &&
      normalizeEntryPath(entry.entryName).endsWith(`/${target}`)
  );
  return suffix ? suffix.getData() : null;
}

/**
 * @param {Record<string, unknown>} metadata
 * @returns {string[]}
 */
export function listApmDataProjectFolders(metadata) {
  /** @type {Set<string>} */
  const folders = new Set();
  for (const key of Object.keys(metadata?.ingredients ?? {})) {
    const normalized = normalizeEntryPath(key);
    const match = normalized.match(/^([^/]+)\/data\/[A-Z]_/);
    if (match) {
      folders.add(match[1]);
    }
  }
  return [...folders];
}

/**
 * @param {Record<string, unknown>} metadata
 * @param {string | null | undefined} bookCode
 * @returns {string | null}
 */
export function selectApmDataProjectFolder(metadata, bookCode) {
  const folders = listApmDataProjectFolders(metadata);
  if (folders.length === 0) {
    return null;
  }
  if (folders.length === 1) {
    return folders[0];
  }
  const book = String(bookCode ?? '')
    .trim()
    .toUpperCase();
  if (!book) {
    return folders[0];
  }
  for (const folder of folders) {
    for (const [key, ingredient] of Object.entries(
      metadata?.ingredients ?? {}
    )) {
      if (!normalizeEntryPath(key).startsWith(`${folder}/`)) {
        continue;
      }
      const scope = /** @type {{ scope?: Record<string, unknown> }} */ (
        ingredient
      ).scope;
      if (scope && Object.prototype.hasOwnProperty.call(scope, book)) {
        return folder;
      }
    }
  }
  return folders[0];
}

/**
 * @param {import('./05-burrito-to-ptf.js').BurritoVirtualEntry[]} entries
 * @param {string} projectFolder
 * @param {string} fileName
 * @returns {unknown[]}
 */
function readApmDataTable(entries, projectFolder, fileName) {
  const bytes = readEntryBytes(entries, `${projectFolder}/data/${fileName}`);
  if (!bytes) {
    return [];
  }
  try {
    const parsed = JSON.parse(bytes.toString('utf-8'));
    return Array.isArray(parsed?.data) ? parsed.data : [];
  } catch (err) {
    console.warn(
      `  Unable to parse ApmData table ${fileName}: ${err?.message ?? String(err)}`
    );
    return [];
  }
}

/**
 * The export lists the steps of every team the exporting user belongs to.
 * Importing them all gives the new project duplicate step names (TT-7277).
 * @param {unknown[]} steps
 * @param {unknown[]} projects
 * @returns {unknown[]}
 */
export function projectTeamSteps(steps, projects) {
  const teamIds = new Set(
    projects.map((project) => relIdNamed(project, 'organization'))
  );
  const teamSteps = steps.filter((step) => {
    const teamId = relIdNamed(step, 'organization');
    return teamId !== null && teamIds.has(teamId);
  });
  return teamSteps.length > 0 ? teamSteps : steps;
}

/**
 * @param {import('./05-burrito-to-ptf.js').BurritoVirtualEntry[]} entries
 * @param {Record<string, unknown>} metadata
 * @param {string | null | undefined} bookCode
 * @returns {{
 *   projectFolder: string;
 *   sections: unknown[];
 *   passages: unknown[];
 *   orgWorkflowSteps: unknown[];
 *   mediafiles: unknown[];
 *   sectionResources: unknown[];
 *   artifactTypes: unknown[];
 *   artifactCategories: unknown[];
 * } | null}
 */
export function loadApmDataSnapshot(entries, metadata, bookCode) {
  const projectFolder = selectApmDataProjectFolder(metadata, bookCode);
  if (!projectFolder) {
    return null;
  }
  const readTable = (fileName) =>
    readApmDataTable(entries, projectFolder, fileName);
  const sections = readTable(APM_DATA_TABLE_FILES.sections);
  const passages = readTable(APM_DATA_TABLE_FILES.passages);
  const orgWorkflowSteps = projectTeamSteps(
    readTable(APM_DATA_TABLE_FILES.orgWorkflowSteps),
    readTable(APM_DATA_TABLE_FILES.projects)
  );
  if (
    sections.length === 0 &&
    passages.length === 0 &&
    orgWorkflowSteps.length === 0
  ) {
    return null;
  }
  return {
    projectFolder,
    sections,
    passages,
    orgWorkflowSteps,
    mediafiles: readTable(APM_DATA_TABLE_FILES.mediafiles),
    sectionResources: readTable(APM_DATA_TABLE_FILES.sectionResources),
    artifactTypes: readTable(APM_DATA_TABLE_FILES.artifactTypes),
    artifactCategories: readTable(APM_DATA_TABLE_FILES.artifactCategories),
  };
}

function relNameVariants(relName) {
  const dashed = relName.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  return [...new Set([relName, dashed])];
}

/**
 * @param {unknown} record
 * @param {string} relName
 * @returns {string | null}
 */
export function relIdNamed(record, relName) {
  const relationships = record?.relationships;
  if (!relationships) {
    return null;
  }
  for (const name of relNameVariants(relName)) {
    const rel = /** @type {{ data?: { id?: string } }} */ (relationships[name]);
    if (typeof rel?.data?.id === 'string') {
      return rel.data.id;
    }
  }
  return null;
}

/**
 * @param {unknown} record
 * @param {string} relName
 * @param {{ type: string; id: string } | null} target
 */
export function setRel(record, relName, target) {
  if (!record || typeof record !== 'object') {
    return;
  }
  const rels = /** @type {Record<string, unknown>} */ (record);
  if (!rels.relationships || typeof rels.relationships !== 'object') {
    rels.relationships = {};
  }
  const relationships = /** @type {Record<string, unknown>} */ (
    rels.relationships
  );
  const value = target
    ? { data: { type: target.type, id: target.id } }
    : { data: null };
  for (const name of relNameVariants(relName)) {
    relationships[name] = value;
  }
}

/**
 * Keeps only the sections of the chosen chapters, so only their resources are
 * imported. Sections with no chapter (book title, movements) stay. A kept
 * section loses its passages from other chapters.
 * @template {{ sections: any[]; passages: any[] }} T
 * @param {T} snapshot
 * @param {(passage: any) => boolean | null} inChapters null: the passage has no chapter
 * @returns {T & { excludedPassageIds: Set<string>; chapterSectionCount: number }}
 */
export function filterApmDataSnapshotByChapters(snapshot, inChapters) {
  const sectionOf = (passage) => relIdNamed(passage, 'section');
  const verdicts = new Map(
    snapshot.passages.map((passage) => [passage.id, inChapters(passage)])
  );
  const withChapters = new Set();
  const inScope = new Set();
  for (const passage of snapshot.passages) {
    const verdict = verdicts.get(passage.id);
    if (verdict === null) {
      continue;
    }
    withChapters.add(sectionOf(passage));
    if (verdict) {
      inScope.add(sectionOf(passage));
    }
  }
  const keepSection = (id) => !withChapters.has(id) || inScope.has(id);
  const keepPassage = (passage) =>
    keepSection(sectionOf(passage)) && verdicts.get(passage.id) !== false;

  const passages = snapshot.passages.filter(keepPassage);
  const kept = new Set(passages.map((passage) => passage.id));
  const sections = snapshot.sections
    .filter((section) => keepSection(section.id))
    .map((section) => {
      const refs = section.relationships?.passages?.data;
      if (!Array.isArray(refs)) {
        return section;
      }
      return {
        ...section,
        relationships: {
          ...section.relationships,
          passages: {
            ...section.relationships.passages,
            data: refs.filter((ref) => verdicts.get(ref?.id) !== false),
          },
        },
      };
    });
  return {
    ...snapshot,
    sections,
    passages,
    excludedPassageIds: new Set(
      snapshot.passages
        .filter((passage) => !kept.has(passage.id))
        .map((passage) => passage.id)
    ),
    chapterSectionCount: inScope.size,
  };
}

/**
 * @param {{
 *   sections: unknown[];
 *   passages: unknown[];
 *   orgWorkflowSteps: unknown[];
 * }} snapshot
 * @param {{
 *   generateId: () => string;
 *   createdAt: string;
 *   user: { id: string };
 *   organization: { id: string };
 *   plan: { id: string };
 * }} context
 * @returns {{
 *   sections: unknown[];
 *   passages: unknown[];
 *   orgWorkflowSteps: unknown[];
 *   idMaps: { section: Map<string, string>; passage: Map<string, string>; orgworkflowstep: Map<string, string> };
 * }} `idMaps` maps each table's exported ids to new ids; online exports
 *   number each table separately, so one map would mix them up (TT-7277).
 */
export function remapApmDataSnapshot(snapshot, context) {
  const { generateId, createdAt, user, organization, plan } = context;
  const idMaps = {
    section: new Map(),
    passage: new Map(),
    orgworkflowstep: new Map(),
  };

  const cloneWithNewIds = (records, idMap) =>
    records.map((record) => {
      const source = /** @type {{ id?: string }} */ (record);
      const oldId = source.id;
      const nextId = generateId();
      if (oldId) {
        idMap.set(oldId, nextId);
      }
      return {
        ...source,
        id: nextId,
        attributes: {
          ...(source.attributes ?? {}),
          dateCreated: createdAt,
          dateUpdated: createdAt,
          'date-created': createdAt,
          'date-updated': createdAt,
        },
        relationships: { ...(source.relationships ?? {}) },
      };
    });

  const orgWorkflowSteps = cloneWithNewIds(
    snapshot.orgWorkflowSteps,
    idMaps.orgworkflowstep
  );
  const sections = cloneWithNewIds(snapshot.sections, idMaps.section);
  const passages = cloneWithNewIds(snapshot.passages, idMaps.passage);

  orgWorkflowSteps.forEach((step) => {
    setRel(step, 'lastModifiedByUser', { type: 'user', id: user.id });
    setRel(step, 'organization', {
      type: 'organization',
      id: organization.id,
    });
  });

  sections.forEach((section) => {
    setRel(section, 'lastModifiedByUser', { type: 'user', id: user.id });
    setRel(section, 'plan', { type: 'plan', id: plan.id });
    setRel(section, 'titleMediafile', null);
    setRel(section, 'editor', null);
    setRel(section, 'transcriber', null);
    setRel(section, 'group', null);
    setRel(section, 'organizationScheme', null);
    const passageRels =
      /** @type {{ data?: Array<{ id?: string; type?: string }> }} */ (
        section.relationships?.passages
      )?.data ?? [];
    section.relationships.passages = {
      data: passageRels
        .map((item) => {
          const mapped = item?.id ? idMaps.passage.get(item.id) : null;
          return mapped ? { type: 'passage', id: mapped } : null;
        })
        .filter(Boolean),
    };
  });

  passages.forEach((passage) => {
    setRel(passage, 'lastModifiedByUser', { type: 'user', id: user.id });
    const sectionId = idMaps.section.get(relIdNamed(passage, 'section'));
    if (sectionId) {
      setRel(passage, 'section', { type: 'section', id: sectionId });
    }
    setRel(passage, 'sharedResource', null);
    setRel(passage, 'passagetype', null);
    passage.relationships.mediafiles = { data: [] };
  });

  return { sections, passages, orgWorkflowSteps, idMaps };
}

export { APM_DATA_TABLE_FILES };
