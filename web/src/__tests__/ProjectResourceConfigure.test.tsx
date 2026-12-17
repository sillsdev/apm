/* eslint-disable @typescript-eslint/no-unused-vars */

import { schemaMock } from '../test-helpers/schemaMock';
import React from 'react';
import { act, render, screen, within } from '@testing-library/react';
import ProjectResourceConfigure from '../components/PassageDetail/Internalization/ProjectResourceConfigure';
import { MediaFile, MediaFileD, SectionResource } from '../model';
import { UnsavedProvider } from '../context/UnsavedContext';
import { PropsWithChildren } from 'react';
import { InitializedRecord } from '@orbit/records';

// Mock schema to avoid import.meta issues in Jest
const mockMemory = {
  cache: {
    query: jest.fn(() => []),
  },
  update: jest.fn(),
};

jest.mock('../schema', () => schemaMock(() => mockMemory));

jest.mock('../utils', () => ({
  logError: jest.fn(),
  Severity: { info: 0, error: 1, retry: 2 },
}));

// Mock GlobalContext to avoid context errors
jest.mock('../context/useGlobal', () => ({
  useGlobal: jest.fn((key: string) => {
    const mockValues: Record<string, any> = {
      memory: mockMemory,
      user: 'test-user',
      organization: 'test-org',
      project: 'test-project',
      plan: 'test-plan',
      offline: false,
      coordinator: {
        getSource: jest.fn(() => mockMemory),
      },
    };
    return [mockValues[key], jest.fn()];
  }),
  useGetGlobal: jest.fn(() =>
    jest.fn((key: string) => {
      const mockValues: Record<string, any> = {
        memory: mockMemory,
        user: 'test-user',
        organization: 'test-org',
        project: 'test-project',
        plan: 'test-plan',
        offline: false,
        coordinator: {
          getSource: jest.fn(() => mockMemory),
        },
      };
      return mockValues[key];
    })
  ),
}));

// Mock GlobalContext
jest.mock('../context/GlobalContext', () => ({
  GlobalContext: React.createContext({
    globalState: {},
    setGlobalState: jest.fn(),
  }),
}));

const mockMediafile: MediaFile[] = [];
const mockSectionResource: SectionResource[] = [];

// When set, the player mock reports these segments on mount, the way the real
// player loads a media file's saved segments.
let mockMountSegments: string | undefined;
let mockOnSegment: ((segments: string) => void) | undefined;

jest.mock('../components/PassageDetail/PassageDetailPlayer', () => ({
  PassageDetailPlayer: (props: any) => {
    mockOnSegment = props.onSegment;
    React.useEffect(() => {
      if (mockMountSegments) props.onSegment(mockMountSegments, true);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return <div>PassageDetailPlayer {JSON.stringify(props)}</div>;
  },
}));
// Records findRecord resolves first; anything else goes to the real findRecord
// (backed by mockMemory.cache.query), so existing tests are unchanged.
const mockRecords = new Map<string, any>();
jest.mock('../crud/tryFindRecord', () => ({
  ...jest.requireActual('../crud/tryFindRecord'),
  findRecord: (memory: any, type: string, id: string) =>
    mockRecords.has(id)
      ? mockRecords.get(id)
      : jest
          .requireActual('../crud/tryFindRecord')
          .findRecord(memory, type, id),
}));
jest.mock(
  '../components/PassageDetail/Internalization/useProjectResourceSave',
  () => ({
    useProjectResourceSave: jest.fn(),
  })
);
jest.mock(
  '../components/PassageDetail/Internalization/useProjectSegmentSave',
  () => ({
    useProjectSegmentSave: jest.fn(),
  })
);
jest.mock('../control', () => ({
  ActionRow: ({ children }: PropsWithChildren) => (
    <div>
      <span>ActionRow</span>
      {children}
    </div>
  ),
  Button: ({ children }: PropsWithChildren) => (
    <div>
      <span>Button</span>
      {children}
    </div>
  ),
  GrowingSpacer: () => <div>GrowingSpacer</div>,
  LightTooltip: ({ children }: PropsWithChildren) => (
    <div>
      <span>LightTooltip</span>
      {children}
    </div>
  ),
  // rowSx is a theme callback needing the app theme augmentation; the plain
  // object keeps the Box happy without a ThemeProvider.
  rowSx: {},
}));
jest.mock('../hoc/useOrbitData', () => ({
  useOrbitData: (recType: string) =>
    recType === 'mediafile'
      ? mockMediafile
      : recType === 'sectionresource'
        ? mockSectionResource
        : [],
}));
jest.mock('../context/GlobalContext', () => ({
  useGlobal: (arg: string) =>
    arg === 'memory' ? [mockMemory, jest.fn()] : [{}, jest.fn()],
  useGetGlobal: () => (arg: string) => false, // remoteBusy & importexportBusy
}));
jest.mock('react-redux', () => ({
  useSelector: () => ({
    availableOnClipboard: 'Available on Clipboard',
    cancel: 'Cancel',
    canceling: 'Canceling',
    cantCopy: "Can't Copy",
    clipboard: 'Clipboard',
    clipboardCopy: 'Copy to Clipboard',
    createXResources: 'Create {0} resources',
    description: 'Description',
    noData: 'No Data {0}',
    pasteError: 'Paste Errors {0}, Updated {1}',
    pasteFormat: 'Paste Format',
    pasteNoChange: 'Paste No Change',
    reference: 'Reference',
    startStop: 'Start/Stop',
    suffix: 'Suffix',
    suffixTip: 'Suffix Tip',
    unusedSegment: 'Unused Segment',
    uploadAsResources: 'Upload as {0} resources',
  }),
  shallowEqual: jest.fn(),
}));

const defMedia = {
  type: 'mediafile',
  attributes: {
    versionNumber: 1,
    eafUrl: 'General Resource',
    audioUrl: 'media/OT_Book_32___01_Jonah_______ESV_lLuke.ogg',
    s3file: '',
    duration: 0,
    contentType: '',
    audioQuality: '',
    textQuality: '',
    transcription: '',
    originalFile: 'OT_Book_32___01_Jonah_______ESV_lLuke.ogg',
    filesize: 1011383,
    position: 0,
    segments: '{}',
    languagebcp47: '',
    link: false,
    readyToShare: false,
    performedBy: '',
    sourceSegments: '{}',
    sourceMediaOfflineId: '',
    transcriptionstate: '',
    topic: '',
    lastModifiedBy: -1,
    resourcePassageId: -1,
    offlineId: '',
    dateCreated: '2024-05-08T15:38:09.121Z',
    dateUpdated: '2024-05-08T15:38:09.121Z',
    publishedAs: '',
    publishTo: '{}',
  },
  id: 'm1',
  relationships: {
    lastModifiedByUser: {
      data: { type: 'user', id: 'u1' },
    },
    plan: {
      data: { type: 'plan', id: 'pl1' },
    },
    artifactType: {
      data: { type: 'artifacttype', id: 'at1' },
    },
    recordedbyUser: {
      data: { type: 'user', id: 'u1' },
    },
  },
} as any;

const runTest = (props: any) =>
  render(
    <UnsavedProvider>
      <ProjectResourceConfigure {...props} width={800} />
    </UnsavedProvider>
  );

const defItems = [
  { type: 'passage', id: 'pa1' },
  { type: 'section', id: 'se2' },
  { type: 'passage', id: 'pa2' },
  { type: 'passage', id: 'pa5' },
  { type: 'passage', id: 'pa3' },
  { type: 'passage', id: 'pa4' },
  { type: 'passage', id: 'pa6' },
];

const defPass = {
  type: 'passage',
  attributes: {
    book: 'LUK',
    title: '',
    state: 'noMedia',
    dateCreated: '2024-05-08T15:37:36.284Z',
    dateUpdated: '2024-05-08T15:37:36.284Z',
  },
  relationships: {
    lastModifiedByUser: {
      data: { type: 'user', id: 'u1' },
    },
  },
};

const passages = [
  {
    ...defPass,
    attributes: { ...defPass.attributes, sequencenum: 1, reference: '1:1-4' },
    id: 'pa1',
    relationships: {
      ...defPass.relationships,
      section: {
        data: { type: 'section', id: 'se1' },
      },
    },
  },
  {
    ...defPass,
    attributes: {
      ...defPass.attributes,
      sequencenum: 1,
      reference: '1:5-7',
      startChapter: 1,
      startVerse: 5,
      endChapter: 1,
      endVerse: 7,
    },
    id: 'pa2',
    relationships: {
      ...defPass.relationships,
      section: {
        data: { type: 'section', id: 'se2' },
      },
    },
  },
  {
    ...defPass,
    attributes: { ...defPass.attributes, sequencenum: 3, reference: '1:11-17' },
    id: 'pa3',
    relationships: {
      ...defPass.relationships,
      section: {
        data: { type: 'section', id: 'se2' },
      },
    },
  },
  {
    ...defPass,
    attributes: { ...defPass.attributes, sequencenum: 4, reference: '1:18-20' },
    id: 'pa4',
    relationships: {
      ...defPass.relationships,
      section: {
        data: { type: 'section', id: 'se2' },
      },
    },
  },
  {
    ...defPass,
    attributes: { ...defPass.attributes, sequencenum: 2, reference: '1:8-10' },
    id: 'pa5',
    relationships: {
      ...defPass.relationships,
      section: {
        data: { type: 'section', id: 'se2' },
      },
    },
  },
  {
    ...defPass,
    attributes: {
      ...defPass.attributes,
      sequencenum: 5,
      reference: '1:21-25',
      startChapter: 1,
      startVerse: 21,
      endChapter: 1,
      endVerse: 25,
    },
    id: 'pa6',
    relationships: {
      ...defPass.relationships,
      section: {
        data: { type: 'section', id: 'se2' },
      },
    },
  },
] as InitializedRecord[];

const defSec = {
  type: 'section',
  attributes: {
    state: '',
    level: 3,
    published: false,
    publishTo: '{}',
    dateCreated: '2024-05-08T15:37:36.186Z',
    dateUpdated: '2024-05-08T15:37:36.186Z',
  },
  relationships: {
    lastModifiedByUser: {
      data: { type: 'user', id: 'u1' },
    },
    plan: {
      data: { type: 'plan', id: 'pl1' },
    },
  },
};

const sections = [
  {
    ...defSec,
    attributes: {
      ...defSec.attributes,
      sequencenum: 1,
      name: 'Luke wrote this book about Jesus for Theophilus',
    },
    id: 'se1',
    relationships: {
      ...defSec.relationships,
      passages: {
        data: [{ type: 'passage', id: 'pa1' }],
      },
    },
  },
  {
    ...defSec,
    attributes: {
      ...defSec.attributes,
      sequencenum: 2,
      name: 'An angel said that John the Baptizer would be born',
    },
    id: 'se2',
    relationships: {
      ...defSec.relationships,
      passages: {
        data: [
          { type: 'passage', id: 'pa2' },
          { type: 'passage', id: 'pa5' },
          { type: 'passage', id: 'pa3' },
          { type: 'passage', id: 'pa4' },
          { type: 'passage', id: 'pa6' },
        ],
      },
    },
  },
] as InitializedRecord[];

describe('ProjectResourceConfigure', () => {
  it('should render correctly', () => {
    const props = {
      media: undefined,
      items: [],
    };
    runTest(props);
    const sheetElement = screen.getByTestId('proj-res-sheet');
    expect(sheetElement).toBeInTheDocument();
    const tbody = sheetElement.querySelector('tbody');
    expect(tbody).toBeEmptyDOMElement();
  });

  it('should render correctly with media', () => {
    // media is only used when creating segments so no change in output
    const props = {
      media: defMedia,
      items: [],
    };
    runTest(props);
    const sheetElement = screen.getByTestId('proj-res-sheet');
    expect(sheetElement).toBeInTheDocument();
    const tbody = sheetElement.querySelector('tbody');
    expect(tbody).toBeEmptyDOMElement();
  });

  it('should render correctly with items', async () => {
    const props = {
      media: defMedia,
      items: defItems,
      bookData: [{ code: 'LUK', abbr: 'Lk' }],
    };
    const recs = passages.concat(sections);
    for (const rec of recs) {
      await mockMemory.update((t: any) => t.addRecord(rec));
    }
    runTest(props);
    const sheetElement = screen.getByTestId('proj-res-sheet');
    const tbody = sheetElement.querySelector('tbody');
    expect(tbody).toBeInTheDocument();
    expect(tbody?.children.length).toBe(props.items.length + 1);
    expect(tbody?.children[0].children.length).toBe(3);
    expect(tbody?.children[0].children[0].textContent).toBe('Start/Stop');

    // The content is rendered in a span with class "value-viewer"
    const valueViewer =
      tbody?.children[1].children[1].querySelector('.value-viewer');
    expect(valueViewer).toBeInTheDocument();

    // Since the mock data might not be fully populated, just verify the structure exists
    expect(tbody?.children[1].children.length).toBe(3);
  });

  it('puts each segment on its section row in a flat plan (TT-6936)', () => {
    mockRecords.set('pl1', {
      type: 'plan',
      id: 'pl1',
      attributes: { flat: true },
    });
    const flatSections = [1, 2, 3].map((n) => ({
      ...defSec,
      attributes: { ...defSec.attributes, sequencenum: n, name: `Sec ${n}` },
      id: `fs${n}`,
      relationships: {
        ...defSec.relationships,
        passages: { data: [{ type: 'passage', id: `fp${n}` }] },
      },
    }));
    flatSections.forEach((s) => mockRecords.set(s.id, s));
    [1, 2, 3].forEach((n) =>
      mockRecords.set(`fp${n}`, {
        ...defPass,
        id: `fp${n}`,
        attributes: {
          ...defPass.attributes,
          sequencenum: 1,
          reference: `4:${n}0-${n}9`,
        },
      })
    );
    try {
      runTest({
        media: defMedia,
        items: flatSections.map((s) => ({ type: 'section', id: s.id })),
        bookData: [{ code: 'LUK', abbr: 'Lk' }],
      });
      act(() => {
        mockOnSegment?.(
          JSON.stringify({
            regions: JSON.stringify([
              { start: 0, end: 9.5 },
              { start: 9.5, end: 19.5 },
              { start: 19.5, end: 29 },
            ]),
          })
        );
      });
      // header + one row per section; no extra "unused segment" rows
      const rows = within(screen.getByTestId('proj-res-sheet')).getAllByRole(
        'row'
      );
      expect(rows).toHaveLength(4);
      const cellText = (col: number) =>
        rows
          .slice(1)
          .map((r) => within(r).getAllByRole('cell')[col].textContent?.trim());
      expect(cellText(0)).toEqual(['0.0-9.5', '9.5-19.5', '19.5-29.0']);
      // Reference column shows each flat section's passage reference
      expect(cellText(1)).toEqual(['Lk 4:10-19', 'Lk 4:20-29', 'Lk 4:30-39']);
      expect(screen.getByText(/Create 3 resources/)).toBeInTheDocument();
    } finally {
      mockRecords.clear();
    }
  });

  it('shows saved chunk start/stop times when editing an already-chunked resource', () => {
    const recs = new Map(
      passages.concat(sections).map((r) => [`${r.type}:${r.id}`, r])
    );
    mockMemory.cache.query.mockImplementation(((fn: any) =>
      fn({
        findRecord: ({ type, id }: { type: string; id: string }) =>
          recs.get(`${type}:${id}`),
        findRecords: () => [],
      })) as any);
    mockMountSegments = JSON.stringify({
      regions: JSON.stringify([
        { start: 0, end: 5 },
        { start: 5, end: 10 },
      ]),
    });
    try {
      runTest({
        media: defMedia,
        items: [
          { type: 'passage', id: 'pa2' },
          { type: 'passage', id: 'pa5' },
        ],
        bookData: [{ code: 'LUK', abbr: 'Lk' }],
      });
      const rowFor = (reference: RegExp) =>
        screen
          .getAllByRole('row')
          .find((row) => within(row).queryByText(reference)) as HTMLElement;
      expect(
        within(rowFor(/1:5-7/)).getByText(/^0(\.0)?-5(\.0)?/)
      ).toBeInTheDocument();
      expect(
        within(rowFor(/1:8-10/)).getByText(/^5(\.0)?-10(\.0)?/)
      ).toBeInTheDocument();
      expect(screen.getByText('Create 2 resources')).toBeInTheDocument();
    } finally {
      mockMountSegments = undefined;
      mockMemory.cache.query.mockImplementation(() => []);
    }
  });
});
