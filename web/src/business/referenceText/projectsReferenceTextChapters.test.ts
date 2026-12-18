import Memory from '@orbit/memory';
import { projectsReferenceTextChapters } from './projectsReferenceTextChapters';

const bible = (id: string) => ({
  id,
  name: id,
  englishName: id,
  language: 'eng',
  textDirection: 'ltr',
  license: '',
  books: 'JHN',
});
const project = (id: string, referenceTexts: unknown[]) => ({
  id,
  type: 'project',
  attributes: { defaultParams: JSON.stringify({ referenceTexts }) },
});
const rel = (type: string, id: string) => ({ data: { type, id } });

const records: Record<string, unknown[]> = {
  project: [project('p1', [bible('BSB')]), project('p2', [bible('BSB')])],
  plan: [
    {
      id: 'pl1',
      type: 'plan',
      relationships: { project: rel('project', 'p1') },
    },
    {
      id: 'pl2',
      type: 'plan',
      relationships: { project: rel('project', 'p2') },
    },
  ],
  section: [
    { id: 's1', type: 'section', relationships: { plan: rel('plan', 'pl1') } },
    { id: 's2', type: 'section', relationships: { plan: rel('plan', 'pl2') } },
  ],
  passage: [
    {
      id: 'a',
      type: 'passage',
      attributes: { book: 'JHN', reference: '3:16' },
      relationships: { section: rel('section', 's1') },
    },
    {
      id: 'b',
      type: 'passage',
      attributes: { book: 'JHN', reference: '3:1-4:2' },
      relationships: { section: rel('section', 's2') },
    },
  ],
};

// Only findRecord and findRecords are read
const memory = {
  cache: {
    query: (
      cb: (q: {
        findRecords: (type: string) => unknown[];
        findRecord: (r: { type: string; id: string }) => unknown;
      }) => unknown
    ) =>
      cb({
        findRecords: (type) => records[type] ?? [],
        findRecord: ({ type, id }) =>
          (records[type] as { id: string }[]).find((r) => r.id === id),
      }),
  },
} as unknown as Memory;

describe('projectsReferenceTextChapters', () => {
  it("lists only the project's passages", () => {
    expect(projectsReferenceTextChapters(memory, ['p1'])).toEqual([
      { id: 'BSB', book: 'JHN', chapter: 3 },
    ]);
  });

  it('lists a chapter two projects share once', () => {
    expect(projectsReferenceTextChapters(memory, ['p1', 'p2'])).toEqual([
      { id: 'BSB', book: 'JHN', chapter: 3 },
      { id: 'BSB', book: 'JHN', chapter: 4 },
    ]);
  });

  it('is empty for a project without Reference Texts', () => {
    records.project.push(project('p3', []));
    expect(projectsReferenceTextChapters(memory, ['p3'])).toEqual([]);
  });
});
