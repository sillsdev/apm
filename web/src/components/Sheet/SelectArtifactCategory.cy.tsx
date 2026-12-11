/**
 * TT-7656: Note Details category picker must show cached categories immediately
 * even when the Orbit remote request queue is busy (mid-work-session).
 */
import React, { useState, type ComponentProps } from 'react';
import { Provider } from 'react-redux';
import { legacy_createStore as createStore, combineReducers } from 'redux';
import LocalizedStrings from 'react-localization';
import Coordinator from '@orbit/coordinator';
import Memory from '@orbit/memory';
import bugsnagClient from '../../auth/bugsnagClient';
import { GlobalProvider } from '../../context/GlobalContext';
import DataProvider from '../../hoc/DataProvider';
import SnackBarProvider from '../../hoc/SnackBar';
import { ArtifactCategoryType } from '../../crud';
import localizationReducer from '../../store/localization/reducers';
import SelectArtifactCategory from './SelectArtifactCategory';

type CategorySaveRef = NonNullable<
  ComponentProps<typeof SelectArtifactCategory>['categorySaveRef']
>;

const TEAM_ID = 'team-1';

type RecordsByKey = Record<string, any>;

const createMockQueryBuilder = (records: RecordsByKey) => ({
  findRecords: (type: string) => {
    const list = Object.entries(records)
      .filter(([key]) => key.startsWith(`${type}:`))
      .map(([, rec]) => rec);
    return Object.assign([...list], {
      filter: (f: { attribute: string; value: unknown }) =>
        list.filter((r) => r.attributes?.[f.attribute] === f.value),
    });
  },
  findRecord: ({ type, id }: { type: string; id: string }) =>
    records[`${type}:${id}`],
});

const createMockMemory = (records: RecordsByKey = {}): Memory => {
  const runQuery = (
    queryFn: (q: ReturnType<typeof createMockQueryBuilder>) => unknown
  ) => queryFn(createMockQueryBuilder(records));
  return {
    cache: {
      query: runQuery,
      liveQuery: (
        queryFn: (q: ReturnType<typeof createMockQueryBuilder>) => unknown
      ) => ({
        subscribe: () => () => {},
        query: () => runQuery(queryFn),
      }),
    },
    query: async (
      queryFn: (q: ReturnType<typeof createMockQueryBuilder>) => unknown
    ) => runQuery(queryFn),
    update: cy.stub().as('memoryUpdate').resolves(),
    keyMap: { idToKey: () => undefined, keyToId: () => undefined },
  } as unknown as Memory;
};

/** Note categories with remoteIds so they survive the online remoteId filter. */
const noteCategories: RecordsByKey = {
  [`organization:${TEAM_ID}`]: {
    id: TEAM_ID,
    type: 'organization',
    attributes: { name: 'Test Team', slug: 'test-team' },
  },
  'artifactcategory:cat1': {
    id: 'cat1',
    type: 'artifactcategory',
    keys: { remoteId: '101' },
    attributes: {
      categoryname: 'Category 1',
      discussion: false,
      resource: false,
      note: true,
      color: '#ff0000',
      specialuse: '',
    },
    relationships: {
      organization: { data: { type: 'organization', id: TEAM_ID } },
      titleMediafile: { data: null },
    },
  },
  'artifactcategory:cat2': {
    id: 'cat2',
    type: 'artifactcategory',
    keys: { remoteId: '102' },
    attributes: {
      categoryname: 'Category 2',
      discussion: false,
      resource: false,
      note: true,
      color: '#00ff00',
      specialuse: '',
    },
    relationships: {
      organization: { data: { type: 'organization', id: TEAM_ID } },
      titleMediafile: { data: null },
    },
  },
  'artifactcategory:chapter': {
    id: 'chapter',
    type: 'artifactcategory',
    keys: { remoteId: '103' },
    attributes: {
      categoryname: 'chapter',
      discussion: false,
      resource: false,
      note: true,
      color: '',
      specialuse: 'chapter',
    },
    relationships: {
      organization: { data: { type: 'organization', id: TEAM_ID } },
      titleMediafile: { data: null },
    },
  },
  // A global and a team Scripture resource category share the slug (TT-7735).
  'artifactcategory:scr-global': {
    id: 'scr-global',
    type: 'artifactcategory',
    keys: { remoteId: '104' },
    attributes: {
      categoryname: 'scripture',
      discussion: false,
      resource: true,
      note: false,
      color: '',
      specialuse: '',
    },
    relationships: {
      organization: { data: null },
      titleMediafile: { data: null },
    },
  },
  'artifactcategory:res-notes': {
    id: 'res-notes',
    type: 'artifactcategory',
    keys: { remoteId: '106' },
    attributes: {
      categoryname: 'Team Notes',
      discussion: false,
      resource: true,
      note: false,
      color: '',
      specialuse: '',
    },
    relationships: {
      organization: { data: { type: 'organization', id: TEAM_ID } },
      titleMediafile: { data: null },
    },
  },
  'artifactcategory:scr-team': {
    id: 'scr-team',
    type: 'artifactcategory',
    keys: { remoteId: '105' },
    attributes: {
      categoryname: 'scripture',
      discussion: false,
      resource: true,
      note: false,
      color: '',
      specialuse: '',
    },
    relationships: {
      organization: { data: { type: 'organization', id: TEAM_ID } },
      titleMediafile: { data: null },
    },
  },
};

const mockSelectArtifactCategoryStrings = new LocalizedStrings({
  en: {
    addNewCategory: 'Add New Category',
    artifactCategory: 'Category',
    duplicateCategory: 'Category already exists.',
    newArtifactCategory: 'New Category',
    scriptureHighlight: '',
  },
});

const mockArtifactCategoryStrings = new LocalizedStrings({
  en: {
    activity: 'Activity',
    biblestory: 'Bible Story',
    bookintro: 'Book Introduction',
    chapter: 'Chapter Number',
    scripture: 'Scripture',
    translationresource: 'Translation Resource',
    uncategorized: 'Uncategorized',
    retelling: 'Community Test Retell',
    grammar: 'Grammar',
    graphic: 'Graphic',
    qanda: 'Question and Answer',
    title: 'Title',
  },
});

const mockStringsReducer = () => {
  const initialState = localizationReducer(undefined, { type: '@@INIT' });
  return {
    ...initialState,
    loaded: true,
    lang: 'en',
    selectArtifactCategory: mockSelectArtifactCategoryStrings,
    artifactCategory: mockArtifactCategoryStrings,
  };
};

const mockStore = createStore(
  combineReducers({
    strings: mockStringsReducer,
    books: () => ({}),
    orbit: () => ({}),
    upload: () => ({}),
    paratext: () => ({}),
    importexport: () => ({}),
    auth: () => ({}),
  })
);

describe('SelectArtifactCategory (TT-7656)', () => {
  let memory: Memory;
  /** Mutable queue length so a late drain can be simulated. */
  let queueLength = 3;

  const createInitialState = (overrides = {}) => ({
    coordinator: {
      getSource: () => ({
        requestQueue: {
          get length() {
            return queueLength;
          },
        },
      }),
    } as unknown as Coordinator,
    errorReporter: bugsnagClient,
    fingerprint: 'test-fingerprint',
    memory,
    latestVersion: '',
    loadComplete: true,
    // Online mode: categories must have remoteId (fixtures do).
    offlineOnly: false,
    organization: TEAM_ID,
    releaseDate: '',
    user: 'test-user-id',
    alertOpen: false,
    autoOpenAddMedia: false,
    changed: false,
    connected: true,
    dataChangeCount: 0,
    developer: false,
    enableOffsite: false,
    home: false,
    importexportBusy: false,
    orbitRetries: 0,
    orgRole: undefined,
    plan: '',
    playingMediaId: '',
    progress: 0,
    project: '',
    projectsLoaded: [],
    projType: '',
    remoteBusy: false,
    saveResult: undefined,
    snackAlert: undefined,
    snackMessage: (<></>) as React.JSX.Element,
    offline: false,
    mobileView: false,
    addStoryOrPassage: false,
    ...overrides,
  });

  beforeEach(() => {
    queueLength = 3;
    // Without this, useCheckOnline fails, flips connected=false, and
    // waitForIt short-circuits — false green on unfixed code.
    cy.intercept('GET', '**/api/AmIOnline/', { statusCode: 200, body: {} });
  });

  // A toggle button stands in for the General Resource radio, which is what
  // adds and removes defaultCategoryIfEmpty in ResourceData.
  const DefaultToggleHost = (props: {
    type: ArtifactCategoryType;
    initCategory: string;
    categorySaveRef?: CategorySaveRef | undefined;
    defaultOn: boolean;
  }) => {
    const [defaultOn, setDefaultOn] = useState(props.defaultOn);
    return (
      <>
        <button
          data-cy="toggle-default"
          onClick={() => setDefaultOn((v) => !v)}
        >
          toggle
        </button>
        <SelectArtifactCategory
          type={props.type}
          initCategory={props.initCategory}
          defaultCategoryIfEmpty={defaultOn ? { slug: 'scripture' } : undefined}
          required={false}
          allowNew
          categorySaveRef={props.categorySaveRef}
        />
      </>
    );
  };

  const mountSelect = ({
    type = ArtifactCategoryType.Note,
    initCategory = 'cat1',
    categorySaveRef,
    defaultOn = false,
  }: {
    type?: ArtifactCategoryType;
    initCategory?: string;
    categorySaveRef?: CategorySaveRef;
    defaultOn?: boolean;
  } = {}) => {
    memory = createMockMemory(noteCategories);
    cy.mount(
      <Provider store={mockStore}>
        <GlobalProvider init={createInitialState()}>
          <DataProvider dataStore={memory}>
            <SnackBarProvider>
              <DefaultToggleHost
                type={type}
                initCategory={initCategory}
                categorySaveRef={categorySaveRef}
                defaultOn={defaultOn}
              />
            </SnackBarProvider>
          </DataProvider>
        </GlobalProvider>
      </Provider>
    );
  };

  // Prefer the combobox input; MUI may not put our id on the value-bearing node.
  const categoryInput = (timeout = 4000) =>
    cy.get('input[role="combobox"]', { timeout });

  it('shows note categories immediately while the remote queue is busy', () => {
    mountSelect();

    // Discriminating: must appear well under a 1s waitForIt poll.
    categoryInput(800).should('have.value', 'Category 1');
    categoryInput().click();
    cy.contains('li', 'Category 1').should('be.visible');
    cy.contains('li', 'Category 2').should('be.visible');
    // specialuse categories are filtered out of the dropdown
    cy.contains('li', 'Chapter Number').should('not.exist');
  });

  it('keeps what the user types when the queue drains late', () => {
    // Fake timers before mount so waitForRemoteQueue's 1s poll is under our control.
    cy.clock();
    mountSelect();
    cy.tick(100);

    // Discriminating under a busy queue: categories must already be present from
    // the local cache (unfixed code is still blocked on waitForRemoteQueue here).
    categoryInput(800).should('have.value', 'Category 1');

    // Type a new category name, then let a late queue drain land.
    categoryInput().clear().type('My New Category');
    queueLength = 0;
    cy.tick(1000);

    // Typed text must survive — late setCategoryId(init) + setInputVal(currentName)
    // used to wipe it when categories finally arrived.
    categoryInput().should('have.value', 'My New Category');
  });

  const mountResource = (opts: {
    initCategory?: string;
    defaultOn?: boolean;
    categorySaveRef?: CategorySaveRef;
  }) =>
    mountSelect({
      type: ArtifactCategoryType.Resource,
      initCategory: '',
      ...opts,
    });

  it("fills an empty field with the team's own category matching the default slug(TT-7735)", () => {
    const saveRef: CategorySaveRef = { current: null };
    mountResource({ defaultOn: true, categorySaveRef: saveRef });

    categoryInput().should('have.value', 'Scripture');
    // Untouched field: save returns the resolved id, the team's over the global.
    cy.then(() => saveRef.current?.()).should('eq', 'scr-team');
  });

  it('no longer passing a default does not remove an already-applied default', () => {
    mountResource({});
    categoryInput().should('have.value', '');
    cy.get('[data-cy=toggle-default]').click();
    categoryInput().should('have.value', 'Scripture');
    cy.get('[data-cy=toggle-default]').click();
    categoryInput().should('have.value', 'Scripture');
  });

  it('does not replace an initial category with the default (TT-7735)', () => {
    mountResource({ initCategory: 'res-notes', defaultOn: true });
    categoryInput().should('have.value', 'Team Notes');
  });

  it('does not replace a picked category with the default (TT-7735)', () => {
    const saveRef: CategorySaveRef = { current: null };
    mountResource({ categorySaveRef: saveRef });
    categoryInput().click();
    cy.contains('li', 'Team Notes').click();
    cy.get('[data-cy=toggle-default]').click();
    categoryInput().should('have.value', 'Team Notes');
    cy.then(() => saveRef.current?.()).should('eq', 'res-notes');
  });

  it('does not replace a typed new category with the default (TT-7735)', () => {
    mountResource({});
    categoryInput().type('Brand New');
    cy.get('[data-cy=toggle-default]').click();
    categoryInput().should('have.value', 'Brand New');
  });
});
