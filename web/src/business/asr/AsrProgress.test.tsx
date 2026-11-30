import React from 'react';
import {
  jest,
  describe,
  beforeEach,
  afterEach,
  it,
  expect,
} from '@jest/globals';
import '@testing-library/jest-dom/jest-globals';
import { act, cleanup, render } from '@testing-library/react';
import type { MediaFileD } from '../../model';

// Orbit mutates records in place; only a useOrbitData subscription re-renders.
let orbitMedia: MediaFileD[] = [];
const mockOrbitListeners = new Set<(records: MediaFileD[]) => void>();
const notifyOrbit = () => {
  orbitMedia = [...orbitMedia];
  mockOrbitListeners.forEach((listener) => listener(orbitMedia));
};

jest.mock('../../hoc/useOrbitData', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    useOrbitData: (model: string) => {
      const [records, setRecords] = React.useState(() =>
        model === 'mediafile' ? orbitMedia : []
      );
      React.useEffect(() => {
        if (model !== 'mediafile') return;
        mockOrbitListeners.add(setRecords);
        return () => {
          mockOrbitListeners.delete(setRecords);
        };
      }, [model]);
      return records;
    },
  };
});

jest.mock('../../crud/tryFindRecord', () => ({
  findRecord: (_memory: unknown, _table: string, id: string) =>
    orbitMedia.find((m) => m.id === id),
}));

jest.mock('../../context/TokenProvider', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return { TokenContext: React.createContext({ state: { accessToken: 't' } }) };
});

const mockAxiosPost = jest.fn<(url?: string) => Promise<unknown>>();
const mockAxiosGet = jest.fn<() => Promise<unknown>>();
jest.mock('../../utils/axios', () => ({
  axiosGet: () => mockAxiosGet(),
  axiosPost: (url: string) => mockAxiosPost(url),
}));

// Method lists already loaded this session, by iso.
let mockCachedMethods: Record<string, string[]> = {};
jest.mock('./asrLanguages', () => ({
  cachedAsrMethods: (iso: string) => mockCachedMethods[iso],
}));

jest.mock('../../hoc/SnackBar', () => ({
  AlertSeverity: { Error: 'error' },
  useSnackBar: () => ({ showMessage: jest.fn() }),
}));

jest.mock('../../crud/remoteId', () => ({
  remoteId: (_table: string, id: string) => id,
}));

const mockPullTableList = jest.fn<(...args: unknown[]) => Promise<void>>(() =>
  Promise.resolve()
);
jest.mock('../../crud/pullTableList', () => ({
  pullTableList: (...args: unknown[]) => mockPullTableList(...args),
}));

jest.mock('../../context/useGlobal', () => ({
  useGlobal: (key: string) => {
    if (key === 'coordinator') {
      return [{ getSource: () => ({}) }, jest.fn()];
    }
    if (key === 'errorReporter') return ['reporter', jest.fn()];
    return [{ keyMap: {} }, jest.fn()];
  },
}));

jest.mock('../../control', () => ({
  Button: ({ children }: { children?: React.ReactNode }) => (
    <button type="button">{children}</button>
  ),
  ActionRow: ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

jest.mock('../../model', () => ({}));

jest.mock('react-redux', () => ({
  useSelector: () => ({
    aiTimeRemaining: 'About {0} remaining',
    aiTakingLonger: 'Taking longer than usual: {0} elapsed',
    aiWillContinue: '{0} will continue',
    aiWillContinueDifferentLanguage:
      'Use settings on {0} for a different language.',
    asrQueued: 'QUEUED',
    asrPending: 'PENDING',
    asrStarted: 'STARTED',
    asrSuccess: 'SUCCESS',
    asrFailure: 'FAILURE',
    recognizeSpeech: 'Recognize speech',
    close: 'Close',
  }),
  shallowEqual: jest.fn(),
}));

jest.mock('../../selector', () => ({
  cardsSelector: jest.fn(),
  mainSelector: jest.fn(),
  wsAudioPlayerSelector: jest.fn(),
  sharedSelector: jest.fn(),
  transcriberSelector: jest.fn(),
}));

jest.mock('./AeroTaskErrorMessage', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('../../utils', () => ({
  infoMsg: jest.fn(),
  logError: jest.fn(),
  Severity: { error: 'error' },
}));

jest.mock('../../crud/useGetAsrSettings', () => ({
  useGetAsrSettings: () => ({
    getAsrSettings: () => undefined,
    getVernacularLanguage: () => ({ bcp47: 'en' }),
  }),
}));

jest.mock('./useNeedsSisterLanguage', () => ({
  useNeedsSisterLanguage: () => ({ needsSister: false }),
}));

const mockProjectSegmentSave =
  jest.fn<(args: { media: MediaFileD; segments: string }) => Promise<void>>();
jest.mock(
  '../../components/PassageDetail/Internalization/useProjectSegmentSave',
  () => ({ useProjectSegmentSave: () => mockProjectSegmentSave })
);

import AsrProgress from './AsrProgress';
import { NamedRegions } from '../../utils/namedSegments';

const trTaskSegments = (taskId: string) =>
  JSON.stringify([
    {
      name: NamedRegions.TRTask,
      regionInfo: JSON.stringify({ regions: [{ label: taskId }] }),
    },
  ]);

const mediaWith = (duration: number, segments = '{}') =>
  ({
    id: 'm1',
    type: 'mediafile',
    attributes: { duration, transcription: '', segments },
  }) as unknown as MediaFileD;

// postTranscribe awaits the saved ASR settings before it starts the run, so
// let that settle before reading the estimate.
const renderAsr = async (
  phonetic = false,
  asrState?: React.ComponentProps<typeof AsrProgress>['asrState'],
  force?: boolean
) => {
  const result = render(
    <AsrProgress
      mediaId="m1"
      phonetic={phonetic}
      asrState={asrState}
      force={force}
      onAsrResult={jest.fn()}
      onClose={jest.fn()}
    />
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return result;
};

describe('AsrProgress estimated time', () => {
  beforeEach(() => {
    mockOrbitListeners.clear();
    localStorage.clear();
    // The transcription request stays in flight for the whole test.
    mockAxiosPost.mockReset();
    mockAxiosGet.mockReset();
    mockProjectSegmentSave.mockReset();
    mockProjectSegmentSave.mockResolvedValue(undefined);
    mockCachedMethods = {};
    mockAxiosPost.mockImplementation(() => new Promise(() => undefined));
    mockAxiosGet.mockImplementation(() => new Promise(() => undefined));
  });

  afterEach(() => {
    cleanup();
  });

  it('updates the estimate when the media record gains a new duration', async () => {
    orbitMedia = [mediaWith(60)];
    await renderAsr();
    expect(document.getElementById('asr-time-estimate')).toHaveTextContent(
      'About 0:45 remaining'
    );

    act(() => {
      orbitMedia[0].attributes.duration = 120;
      notifyOrbit();
    });

    expect(document.getElementById('asr-time-estimate')).toHaveTextContent(
      'About 1:15 remaining'
    );
  });

  it('shows only elapsed time while transcribing a recording with no stored duration', async () => {
    orbitMedia = [mediaWith(0)];
    await renderAsr();
    expect(mockAxiosPost).toHaveBeenCalled();
    expect(document.getElementById('asr-time-estimate')).toHaveTextContent(
      /^0:00$/
    );
  });

  it('estimates from earlier transcriptions with the same model', async () => {
    // total = 10 + 1 * duration
    const samples = [10, 20, 40, 80, 160].map((d) => ({
      durationSec: d,
      totalMs: (10 + d) * 1000,
      at: 0,
    }));
    // No method chosen: the run is timed under the service default.
    localStorage.setItem(
      'aiTiming-transcription:default',
      JSON.stringify(samples)
    );
    orbitMedia = [mediaWith(60)];
    await renderAsr();
    expect(document.getElementById('asr-time-estimate')).toHaveTextContent(
      'About 1:10 remaining'
    );
  });

  it('keeps the time remaining when the poll reports clip progress', async () => {
    jest.useFakeTimers();
    try {
      orbitMedia = [mediaWith(60)];
      mockAxiosPost.mockResolvedValue({
        data: {
          data: {
            id: 'm1',
            type: 'mediafile',
            attributes: {
              duration: 60,
              transcription: '',
              segments: trTaskSegments('task-pending'),
            },
          },
        },
      });
      mockAxiosGet.mockResolvedValue({
        state: 'PENDING',
        result: {
          items: [
            {
              clip: 'a.wav',
              state: 'PENDING',
              progress: { completed: 0, total: 1 },
              segments: [],
            },
          ],
        },
      });
      render(
        <AsrProgress
          mediaId="m1"
          phonetic={false}
          onAsrResult={jest.fn()}
          onClose={jest.fn()}
        />
      );
      await act(async () => {
        await Promise.resolve();
      });
      await act(async () => {
        jest.advanceTimersByTime(5000);
        await Promise.resolve();
      });

      expect(document.getElementById('asr-progress-count')).toHaveTextContent(
        '0/1'
      );
      expect(document.getElementById('asr-time-estimate')).toHaveTextContent(
        /remaining/
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it('times phonetic runs apart from script runs', async () => {
    const samples = [10, 20, 40, 80, 160].map((d) => ({
      durationSec: d,
      totalMs: (10 + d) * 1000,
      at: 0,
    }));
    localStorage.setItem(
      'aiTiming-transcription:phonetic',
      JSON.stringify(samples)
    );
    orbitMedia = [mediaWith(60)];
    await renderAsr(true);
    expect(document.getElementById('asr-time-estimate')).toHaveTextContent(
      'About 1:10 remaining'
    );
  });
});

describe('AsrProgress method on the request', () => {
  const asrWith = (asrMethod: string) => ({
    target: 'Alphabet',
    language: {
      bcp47: 'fr',
      languageName: 'French',
      font: '',
      rtl: false,
      spellCheck: false,
    },
    asrIso: 'fra',
    asrMethod,
    dialect: undefined,
    selectRoman: false,
  });
  const postedUrl = () => mockAxiosPost.mock.calls[0]?.[0] ?? '';

  beforeEach(() => {
    mockOrbitListeners.clear();
    mockAxiosPost.mockReset();
    mockAxiosGet.mockReset();
    mockProjectSegmentSave.mockReset();
    mockProjectSegmentSave.mockResolvedValue(undefined);
    mockAxiosPost.mockImplementation(() => new Promise(() => undefined));
    mockAxiosGet.mockImplementation(() => new Promise(() => undefined));
    mockCachedMethods = {};
    orbitMedia = [mediaWith(60)];
  });

  it('leaves off a method the cached list no longer offers', async () => {
    mockCachedMethods = { fra: ['whisper', 'w2v-bert'] };
    await renderAsr(false, asrWith('mms'));
    expect(postedUrl()).toMatch(/\/fra\/false$/);
  });

  it('sends a method the cached list still offers', async () => {
    mockCachedMethods = { fra: ['whisper', 'mms'] };
    await renderAsr(false, asrWith('mms'));
    expect(postedUrl()).toMatch(/\/fra\/false\/mms$/);
  });

  it('sends the saved method when no list is cached', async () => {
    await renderAsr(false, asrWith('mms'));
    expect(postedUrl()).toMatch(/\/fra\/false\/mms$/);
  });
});

describe('AsrProgress in-flight task', () => {
  beforeEach(() => {
    mockOrbitListeners.clear();
    mockAxiosPost.mockReset();
    mockAxiosGet.mockReset();
    mockProjectSegmentSave.mockReset();
    mockProjectSegmentSave.mockResolvedValue(undefined);
    mockAxiosGet.mockImplementation(() => new Promise(() => undefined));
    mockCachedMethods = {};
  });

  afterEach(() => {
    cleanup();
  });

  it('pulls the mediafile when the POST returns a task', async () => {
    orbitMedia = [mediaWith(60)];
    const forceRefresh = jest.fn();
    mockPullTableList.mockClear();
    mockAxiosPost.mockResolvedValue({
      data: {
        data: {
          id: 'm1',
          type: 'mediafile',
          attributes: {
            duration: 60,
            transcription: '',
            segments: trTaskSegments('task-from-post'),
          },
        },
      },
    });

    render(
      <AsrProgress
        mediaId="m1"
        phonetic={false}
        onAsrResult={jest.fn()}
        forceRefresh={forceRefresh}
        onClose={jest.fn()}
      />
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(mockPullTableList).toHaveBeenCalledWith(
      'mediafile',
      ['m1'],
      expect.anything(),
      expect.anything(),
      expect.anything(),
      'reporter'
    );
    expect(forceRefresh).toHaveBeenCalled();
  });

  it('resumes a stored TRTask instead of posting again', async () => {
    orbitMedia = [mediaWith(60, trTaskSegments('task-resume'))];
    mockAxiosPost.mockImplementation(() => new Promise(() => undefined));

    await renderAsr(false, undefined, false);

    expect(mockAxiosPost).not.toHaveBeenCalled();
  });

  it('starts a new task when force is set even if a TRTask is stored', async () => {
    orbitMedia = [mediaWith(60, trTaskSegments('task-old'))];
    mockAxiosPost.mockImplementation(() => new Promise(() => undefined));

    await renderAsr(false, undefined, true);

    expect(mockAxiosPost).toHaveBeenCalled();
  });

  it('re-runs when force is set even if a transcription already exists', async () => {
    orbitMedia = [
      {
        ...mediaWith(60),
        attributes: {
          ...mediaWith(60).attributes,
          transcription: 'already transcribed',
        },
      } as MediaFileD,
    ];
    mockAxiosPost.mockImplementation(() => new Promise(() => undefined));

    await renderAsr(false, undefined, true);

    expect(mockAxiosPost).toHaveBeenCalled();
  });

  it('stops with transcription exists when not forced', async () => {
    const onClose = jest.fn();
    orbitMedia = [
      {
        ...mediaWith(60),
        attributes: {
          ...mediaWith(60).attributes,
          transcription: 'already transcribed',
        },
      } as MediaFileD,
    ];
    mockAxiosPost.mockImplementation(() => new Promise(() => undefined));

    render(
      <AsrProgress
        mediaId="m1"
        phonetic={false}
        onAsrResult={jest.fn()}
        onClose={onClose}
      />
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(mockAxiosPost).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('uses local verse marks when the POST response omits Verse regions', async () => {
    jest.useFakeTimers();
    try {
      const verseInfo = JSON.stringify({
        regions: [
          { start: 0, end: 10, label: '1:1-5' },
          { start: 10, end: 20, label: '1:6-7' },
        ],
      });
      const localSegments = JSON.stringify([
        { name: NamedRegions.Verse, regionInfo: verseInfo },
      ]);
      orbitMedia = [mediaWith(60, localSegments)];
      const onAsrResult = jest.fn();
      mockAxiosPost.mockResolvedValue({
        data: {
          data: {
            id: 'm1',
            type: 'mediafile',
            attributes: {
              duration: 60,
              transcription: '',
              // Server returns the new task only — no Verse regions.
              segments: trTaskSegments('task-verses'),
            },
          },
        },
      });
      mockAxiosGet.mockResolvedValue({
        state: 'SUCCESS',
        result: {
          items: [
            {
              clip: 'a.wav',
              state: 'SUCCESS',
              segments: [
                {
                  start: 0,
                  end: 10,
                  transcription: { sister_transcription: 'one' },
                },
                {
                  start: 10,
                  end: 20,
                  transcription: { sister_transcription: 'two' },
                },
              ],
            },
          ],
        },
      });

      render(
        <AsrProgress
          mediaId="m1"
          phonetic={false}
          onAsrResult={onAsrResult}
          onClose={jest.fn()}
        />
      );
      await act(async () => {
        await Promise.resolve();
      });
      await act(async () => {
        jest.advanceTimersByTime(5000);
        await Promise.resolve();
      });

      expect(onAsrResult).toHaveBeenCalledWith({
        full: '\\v 1-5 one \\v 6-7 two',
        changed: false,
      });
    } finally {
      jest.useRealTimers();
    }
  });

  const twoVerseLocalSegments = () => {
    const verseInfo = JSON.stringify({
      regions: [
        { start: 0, end: 10, label: '1:1' },
        { start: 10, end: 20, label: '1:2' },
      ],
    });
    return JSON.stringify([
      { name: NamedRegions.Verse, regionInfo: verseInfo },
    ]);
  };

  const mockForceClipSuccess = () => {
    mockAxiosPost.mockResolvedValue({
      data: {
        data: {
          id: 'm1',
          type: 'mediafile',
          attributes: {
            duration: 60,
            transcription: '',
            segments: trTaskSegments('task-force-clip'),
          },
        },
      },
    });
    mockAxiosGet.mockResolvedValue({
      state: 'SUCCESS',
      result: {
        items: [
          {
            clip: 'a.wav',
            state: 'SUCCESS',
            segments: [
              {
                start: 0,
                end: 10,
                transcription: { sister_transcription: 'one-new' },
              },
              {
                start: 10,
                end: 20,
                transcription: { sister_transcription: 'two-new' },
              },
            ],
          },
        ],
      },
    });
  };

  const runClipToTranscription = async (
    props: Partial<React.ComponentProps<typeof AsrProgress>>
  ) => {
    const onAsrResult = jest.fn();
    jest.useFakeTimers();
    try {
      render(
        <AsrProgress
          mediaId="m1"
          phonetic={false}
          onAsrResult={onAsrResult}
          onClose={jest.fn()}
          {...props}
        />
      );
      await act(async () => {
        await Promise.resolve();
      });
      await act(async () => {
        jest.advanceTimersByTime(5000);
        await Promise.resolve();
      });
    } finally {
      jest.useRealTimers();
    }
    return onAsrResult;
  };

  // The whole result goes to the caller; Replace or Insert decides what to
  // keep against the pane when it is applied (TT-7856).
  it.each([false, true])('sends the whole result (force %s)', async (force) => {
    orbitMedia = [mediaWith(60, twoVerseLocalSegments())];
    mockForceClipSuccess();

    const onAsrResult = await runClipToTranscription({ force });

    expect(onAsrResult).toHaveBeenCalledWith({
      full: '\\v 1 one-new \\v 2 two-new',
      changed: force,
    });
  });

  // TT-7856 stories 4 and 5: run again only to fill empty verses or when the
  // settings (e.g. the model) differ from the run that made the transcription.
  describe('on a recording that already has a transcription', () => {
    const french = (asrMethod?: string) => ({
      target: 'Alphabet',
      language: {
        bcp47: 'fr',
        languageName: 'French',
        font: '',
        rtl: false,
        spellCheck: false,
      },
      asrIso: 'fra',
      asrMethod,
      dialect: undefined,
      selectRoman: false,
    });
    const asrRunRegion = (method?: string) => ({
      name: NamedRegions.AsrRun,
      regionInfo: JSON.stringify({
        iso: 'fra',
        method,
        phonetic: false,
        romanize: false,
      }),
    });
    const verseRegion = () =>
      (JSON.parse(twoVerseLocalSegments()) as object[])[0];
    const mediaOf = (transcription: string, regions: object[]) =>
      ({
        id: 'm1',
        type: 'mediafile',
        attributes: {
          duration: 60,
          transcription,
          segments: JSON.stringify(regions),
        },
      }) as unknown as MediaFileD;

    beforeEach(() => {
      mockAxiosPost.mockImplementation(() => new Promise(() => undefined));
    });

    it('runs to fill verses that have no words', async () => {
      orbitMedia = [mediaOf('\\v 1 words \\v 2 ', [verseRegion()])];

      await renderAsr(false, french());

      expect(mockAxiosPost).toHaveBeenCalled();
    });

    it('judges by the editor text when a verse was cleared but not saved', async () => {
      orbitMedia = [mediaOf('\\v 1 words \\v 2 more', [verseRegion()])];

      render(
        <AsrProgress
          mediaId="m1"
          phonetic={false}
          asrState={french()}
          onAsrResult={jest.fn()}
          getCurrentText={() => '\\v 1 words \\v 2 '}
          onClose={jest.fn()}
        />
      );
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      expect(mockAxiosPost).toHaveBeenCalled();
    });

    it('stops when every timed verse has words', async () => {
      orbitMedia = [mediaOf('\\v 1 words \\v 2 more', [verseRegion()])];

      await renderAsr(false, french());

      expect(mockAxiosPost).not.toHaveBeenCalled();
    });

    it('runs when the transcription came from another model', async () => {
      orbitMedia = [mediaOf('done', [asrRunRegion(undefined)])];

      await renderAsr(false, french('mms'));

      expect(mockAxiosPost).toHaveBeenCalled();
    });

    it('stops when the transcription came from the same settings', async () => {
      orbitMedia = [mediaOf('done', [asrRunRegion('mms')])];

      await renderAsr(false, french('mms'));

      expect(mockAxiosPost).not.toHaveBeenCalled();
    });

    it('takes a transcription with no record to be from the default model', async () => {
      orbitMedia = [mediaOf('done', [])];

      await renderAsr(false, french('mms'));

      expect(mockAxiosPost).toHaveBeenCalled();
    });

    it('marks the result changed when the model differs', async () => {
      orbitMedia = [
        mediaOf('\\v 1 old \\v 2 old', [verseRegion(), asrRunRegion()]),
      ];
      mockForceClipSuccess();

      const onAsrResult = await runClipToTranscription({
        asrState: french('mms'),
      });

      expect(onAsrResult).toHaveBeenCalledWith({
        full: '\\v 1 one-new \\v 2 two-new',
        changed: true,
      });
    });

    it('saves the settings of a finished run on the recording', async () => {
      orbitMedia = [mediaOf('', [verseRegion()])];
      mockForceClipSuccess();

      await runClipToTranscription({ asrState: french('mms') });
      await act(async () => {
        await Promise.resolve();
      });

      const saved = mockProjectSegmentSave.mock.calls.at(-1)?.[0].segments;
      const region = (
        JSON.parse(saved ?? '[]') as { name: string; regionInfo: string }[]
      ).find((r) => r.name === NamedRegions.AsrRun);
      expect(JSON.parse(region?.regionInfo ?? '{}')).toEqual({
        iso: 'fra',
        method: 'mms',
        phonetic: false,
        romanize: false,
      });
    });
  });
});
