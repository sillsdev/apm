/* eslint-disable @typescript-eslint/no-unused-vars */

import { schemaMock } from '../test-helpers/schemaMock';
import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import ProjectResourceConfigure from '../components/PassageDetail/Internalization/ProjectResourceConfigure';
import { MediaFile, MediaFileD, SectionResource } from '../model';
import { UnsavedProvider } from '../context/UnsavedContext';
import { PropsWithChildren } from 'react';
import { InitializedRecord } from '@orbit/records';
import { useProjectResourceSave } from '../components/PassageDetail/Internalization/useProjectResourceSave';
import { useProjectSegmentSave } from '../components/PassageDetail/Internalization/useProjectSegmentSave';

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
let mockPlayerProps: any;

jest.mock('../components/PassageDetail/PassageDetailPlayer', () => ({
  PassageDetailPlayer: (props: any) => {
    mockOnSegment = props.onSegment;
    mockPlayerProps = props;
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
  findRecords: (memory: any, type: string) => {
    const recs = [...mockRecords.values()].filter((r) => r.type === type);
    return recs.length > 0
      ? recs
      : jest.requireActual('../crud/tryFindRecord').findRecords(memory, type);
  },
}));
jest.mock(
  '../components/PassageDetail/Internalization/projectResourceAssignments',
  () => ({
    ...jest.requireActual(
      '../components/PassageDetail/Internalization/projectResourceAssignments'
    ),
    removeUnselectedProjectResourceAssignments: jest.fn(() =>
      Promise.resolve()
    ),
  })
);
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
  Button: ({
    children,
    onClick,
    disabled,
  }: PropsWithChildren<{ onClick?: () => void; disabled?: boolean }>) => (
    <button onClick={onClick} disabled={disabled}>
      <span>Button</span>
      {children}
    </button>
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

  describe('chunking into section and passage rows (TT-6936)', () => {
    const bookData = [{ code: 'LUK', abbr: 'Lk' }];
    const setPlan = (flat: boolean) =>
      mockRecords.set('pl1', { type: 'plan', id: 'pl1', attributes: { flat } });
    const addSection = (id: string, n: number, passageIds: string[]) =>
      mockRecords.set(id, {
        ...defSec,
        attributes: { ...defSec.attributes, sequencenum: n, name: `Sec ${n}` },
        id,
        relationships: {
          ...defSec.relationships,
          passages: {
            data: passageIds.map((p) => ({ type: 'passage', id: p })),
          },
        },
      });
    const addPassage = (
      id: string,
      sectionId: string,
      n: number,
      ref: string
    ) =>
      mockRecords.set(id, {
        ...defPass,
        id,
        attributes: { ...defPass.attributes, sequencenum: n, reference: ref },
        relationships: {
          ...defPass.relationships,
          section: { data: { type: 'section', id: sectionId } },
        },
      });
    /** Flat plan: section fsN holds one passage fpN with reference refs[N-1]. */
    const setupFlat = (refs: string[]) => {
      setPlan(true);
      refs.forEach((ref, i) => {
        addSection(`fs${i + 1}`, i + 1, [`fp${i + 1}`]);
        addPassage(`fp${i + 1}`, `fs${i + 1}`, 1, ref);
      });
      return refs.map((_, i) => ({ type: 'section', id: `fs${i + 1}` }));
    };
    const sendSegments = (regions: { start: number; end: number }[]) =>
      act(() => {
        mockOnSegment?.(JSON.stringify({ regions: JSON.stringify(regions) }));
      });
    const threeSegments = [
      { start: 0, end: 9.5 },
      { start: 9.5, end: 19.5 },
      { start: 19.5, end: 29 },
    ];
    const rows = () =>
      within(screen.getByTestId('proj-res-sheet')).getAllByRole('row');
    const cellText = (col: number) =>
      rows()
        .slice(1)
        .map((r) => within(r).getAllByRole('cell')[col].textContent?.trim());

    afterEach(() => {
      mockRecords.clear();
      jest.mocked(useProjectResourceSave).mockReset();
      jest.mocked(useProjectSegmentSave).mockReset();
    });

    it('puts each segment on its section row in a flat plan', () => {
      const items = setupFlat(['4:10-19', '4:20-29', '4:30-39']);
      runTest({ media: defMedia, items, bookData });
      sendSegments(threeSegments);
      // header + one row per section; no extra "unused segment" rows
      expect(rows()).toHaveLength(4);
      expect(cellText(0)).toEqual(['0.0-9.5', '9.5-19.5', '19.5-29.0']);
      // Reference column shows each flat section's passage reference
      expect(cellText(1)).toEqual(['Lk 4:10-19', 'Lk 4:20-29', 'Lk 4:30-39']);
      expect(screen.getByText(/Create 3 resources/)).toBeInTheDocument();
    });

    it('labels a flat section whose passage has no reference by its name', () => {
      const items = setupFlat(['4:10-19', '']);
      runTest({ media: defMedia, items, bookData });
      expect(cellText(1)).toEqual(['Lk 4:10-19', 'Sec 2']);
    });

    it('pastes back the segments copied from a flat plan', async () => {
      const writeText = jest.fn(() => Promise.resolve());
      Object.assign(navigator, { clipboard: { writeText } });
      const items = setupFlat(['4:10-19', '4:20-29', '4:30-39']);
      runTest({ media: defMedia, items, bookData });
      sendSegments(threeSegments);
      await act(async () => {
        fireEvent.click(screen.getByText('Copy to Clipboard'));
      });
      const copied = (writeText.mock.calls as unknown as string[][])[0][0];
      expect(copied.split('\n')).toHaveLength(3);
      // select a cell so the sheet listens for paste
      fireEvent.mouseDown(within(rows()[1]).getAllByRole('cell')[0]);
      fireEvent.mouseUp(within(rows()[1]).getAllByRole('cell')[0]);
      const paste = new Event('paste', { bubbles: true }) as any;
      paste.clipboardData = { getData: () => copied };
      act(() => {
        document.dispatchEvent(paste);
      });
      expect(screen.queryByText('Paste No Change')).toBeNull();
      expect(
        JSON.parse(
          JSON.parse(mockPlayerProps.suggestedSegments.segments).regions
        )
      ).toEqual(threeSegments);
    });

    it('saves one resource per flat section row', async () => {
      const save = jest.fn(() => Promise.resolve());
      jest.mocked(useProjectResourceSave).mockReturnValue(save as any);
      jest
        .mocked(useProjectSegmentSave)
        .mockReturnValue(jest.fn(() => Promise.resolve()) as any);
      const items = setupFlat(['4:10-19', '4:20-29']);
      runTest({ media: defMedia, items, bookData });
      sendSegments(threeSegments.slice(0, 2));
      await act(async () => {
        fireEvent.click(screen.getByText(/Create 2 resources/));
      });
      expect(save).toHaveBeenCalledTimes(2);
      expect(
        save.mock.calls.map((c: any) => [
          c[0].i.section.id,
          c[0].i.passage,
          c[0].limitValue.trim(),
        ])
      ).toEqual([
        ['fs1', undefined, '0.0-9.5'],
        ['fs2', undefined, '9.5-19.5'],
      ]);
    });

    it('spans a non-flat section header over its passage rows', () => {
      setPlan(false);
      addSection('hs1', 1, ['hp1', 'hp2']);
      addPassage('hp1', 'hs1', 1, '4:1-5');
      addPassage('hp2', 'hs1', 2, '4:6-9');
      runTest({
        media: defMedia,
        items: [
          { type: 'section', id: 'hs1' },
          { type: 'passage', id: 'hp1' },
          { type: 'passage', id: 'hp2' },
        ],
        bookData,
      });
      sendSegments(threeSegments.slice(0, 2));
      expect(rows()).toHaveLength(4);
      expect(cellText(0)).toEqual(['0.0-19.5', '0.0-9.5', '9.5-19.5']);
      expect(cellText(1)).toEqual(['Sec 1', 'Lk 4:1-5', 'Lk 4:6-9']);
    });

    it('gives a non-flat section with no selected passages its own segment', () => {
      setPlan(false);
      addSection('hs0', 1, ['hp0']);
      addPassage('hp0', 'hs0', 1, '3:1-5');
      addSection('hs1', 2, ['hp1', 'hp2']);
      addPassage('hp1', 'hs1', 1, '4:1-5');
      addPassage('hp2', 'hs1', 2, '4:6-9');
      runTest({
        media: defMedia,
        items: [
          { type: 'section', id: 'hs0' },
          { type: 'section', id: 'hs1' },
          { type: 'passage', id: 'hp1' },
          { type: 'passage', id: 'hp2' },
        ],
        bookData,
      });
      sendSegments(threeSegments);
      expect(rows()).toHaveLength(5);
      expect(cellText(0)).toEqual([
        '0.0-9.5',
        '9.5-29.0',
        '9.5-19.5',
        '19.5-29.0',
      ]);
      // a non-flat section keeps its name, not a passage reference
      expect(cellText(1)[0]).toBe('Sec 1');
    });
  });

  describe('Reference cells show what they store', () => {
    const bookData = [{ code: 'LUK', abbr: 'Lk' }];
    const addSection = (id: string, n: number, name: string) =>
      mockRecords.set(id, {
        ...defSec,
        attributes: { ...defSec.attributes, sequencenum: n, name },
        id,
      });
    const addPassage = (
      id: string,
      sectionId: string,
      n: number,
      ref: string
    ) =>
      mockRecords.set(id, {
        ...defPass,
        id,
        attributes: { ...defPass.attributes, sequencenum: n, reference: ref },
        relationships: {
          ...defPass.relationships,
          section: { data: { type: 'section', id: sectionId } },
        },
      });
    const sendSegments = (regions: { start: number; end: number }[]) =>
      act(() => {
        mockOnSegment?.(JSON.stringify({ regions: JSON.stringify(regions) }));
      });
    const rows = () =>
      within(screen.getByTestId('proj-res-sheet')).getAllByRole('row');
    const cellText = (col: number) =>
      rows()
        .slice(1)
        .map((r) => within(r).getAllByRole('cell')[col].textContent?.trim());
    const copy = async () => {
      const writeText = jest.fn(() => Promise.resolve());
      Object.assign(navigator, { clipboard: { writeText } });
      await act(async () => {
        fireEvent.click(screen.getByText('Copy to Clipboard'));
      });
      return (writeText.mock.calls as unknown as string[][])[0][0];
    };
    const paste = (text: string) => {
      // select a cell so the sheet listens for paste
      fireEvent.mouseDown(within(rows()[1]).getAllByRole('cell')[0]);
      fireEvent.mouseUp(within(rows()[1]).getAllByRole('cell')[0]);
      const event = new Event('paste', { bubbles: true }) as any;
      event.clipboardData = { getData: () => text };
      act(() => {
        document.dispatchEvent(event);
      });
    };

    beforeEach(() => {
      mockRecords.set('pl1', {
        type: 'plan',
        id: 'pl1',
        attributes: { flat: false },
      });
    });
    afterEach(() => {
      mockRecords.clear();
      jest.mocked(useProjectResourceSave).mockReset();
      jest.mocked(useProjectSegmentSave).mockReset();
    });

    it('copies exactly the Reference text shown for section and passage rows', async () => {
      addSection('hs1', 1, 'Sec 1');
      addPassage('hp1', 'hs1', 1, '4:1-5');
      runTest({
        media: defMedia,
        items: [
          { type: 'section', id: 'hs1' },
          { type: 'passage', id: 'hp1' },
        ],
        bookData,
      });
      sendSegments([{ start: 0, end: 9.5 }]);
      const shown = cellText(1);
      expect(shown).toEqual(['Sec 1', 'Lk 4:1-5']);
      const copied = (await copy()).split('\n').map((l) => l.split('\t')[1]);
      expect(copied).toEqual(shown);
    });

    it('names a chunk with a blank Title by the Reference shown', async () => {
      const save = jest.fn(() => Promise.resolve());
      jest.mocked(useProjectResourceSave).mockReturnValue(save as any);
      jest
        .mocked(useProjectSegmentSave)
        .mockReturnValue(jest.fn(() => Promise.resolve()) as any);
      addSection('hs1', 1, 'Sec 1');
      addPassage('hp1', 'hs1', 1, '4:1-5');
      runTest({
        media: defMedia,
        items: [{ type: 'passage', id: 'hp1' }],
        bookData,
      });
      sendSegments([{ start: 0, end: 9.5 }]);
      await act(async () => {
        fireEvent.click(screen.getByText(/Create 1 resources/));
      });
      expect(save).toHaveBeenCalledTimes(1);
      expect((save.mock.calls as any)[0][0].topicIn).toContain('Lk 4:1-5');
      expect((save.mock.calls as any)[0][0].topicIn).not.toContain('1.1');
    });

    it('ignores blank lines in a pasted spreadsheet', () => {
      addSection('hs1', 1, 'Sec 1');
      addSection('hs2', 2, 'Sec 2');
      runTest({
        media: defMedia,
        items: [
          { type: 'section', id: 'hs1' },
          { type: 'section', id: 'hs2' },
        ],
        bookData,
      });
      paste('0.0-9.5\tSec 1\t\n\n\n9.5-19.5\tSec 2\t');
      expect(
        JSON.parse(
          JSON.parse(mockPlayerProps.suggestedSegments.segments).regions
        )
      ).toEqual([
        { start: 0, end: 9.5 },
        { start: 9.5, end: 19.5 },
      ]);
    });

    it('pastes repeated references onto their rows in order', async () => {
      addSection('hs1', 1, 'Introduction');
      addSection('hs2', 2, 'Introduction');
      runTest({
        media: defMedia,
        items: [
          { type: 'section', id: 'hs1' },
          { type: 'section', id: 'hs2' },
        ],
        bookData,
      });
      expect(cellText(1)).toEqual(['Introduction', 'Introduction']);
      paste('0.0-9.5\tIntroduction\tFirst\n9.5-19.5\tIntroduction\tSecond');
      // each "Introduction" row got its own pasted segment, not both the same
      expect(
        JSON.parse(
          JSON.parse(mockPlayerProps.suggestedSegments.segments).regions
        )
      ).toEqual([
        { start: 0, end: 9.5 },
        { start: 9.5, end: 19.5 },
      ]);
    });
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

  it('prepopulates Title from the saved chunks and Suffix from the media note for edit of general resource', () => {
    const recs = new Map(
      passages.concat(sections).map((r) => [`${r.type}:${r.id}`, r])
    );
    mockMemory.cache.query.mockImplementation(((fn: any) =>
      fn({
        findRecord: ({ type, id }: { type: string; id: string }) =>
          recs.get(`${type}:${id}`),
        findRecords: () => [],
      })) as any);
    const chunk = (id: string, passage: string, label: string) =>
      ({
        type: 'mediafile',
        id,
        attributes: {
          topic: `${label} v2`,
          segments: JSON.stringify([
            {
              name: 'ProjRes',
              regionInfo: JSON.stringify([{ start: 0, end: 5, label }]),
            },
          ]),
        },
        relationships: {
          passage: { data: { type: 'passage', id: passage } },
          sourceMedia: { data: { type: 'mediafile', id: 'm1' } },
        },
      }) as any;
    mockMediafile.push(
      chunk('c1', 'pa2', 'Intro part one'),
      chunk('c2', 'pa5', 'Part two')
    );
    try {
      runTest({
        media: {
          ...defMedia,
          attributes: { ...defMedia.attributes, note: 'v2' },
        },
        items: [
          { type: 'passage', id: 'pa2' },
          { type: 'passage', id: 'pa5' },
        ],
        bookData: [{ code: 'LUK', abbr: 'Lk' }],
      });
      const rows = screen.getAllByRole('row');
      expect(within(rows[1]).getByText('Intro part one')).toBeInTheDocument();
      expect(within(rows[2]).getByText('Part two')).toBeInTheDocument();
      expect(screen.getByLabelText('Suffix')).toHaveValue('v2');
    } finally {
      mockMediafile.length = 0;
      mockMemory.cache.query.mockImplementation(() => []);
    }
  });
});
