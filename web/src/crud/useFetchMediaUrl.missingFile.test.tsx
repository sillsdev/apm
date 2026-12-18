/**
 * TT-7776: Work Alone media has a local path rather than an http url, so a
 * deleted file was reported as fetched. Real hook, dataPath and player; only
 * the desktop IPC layer is stubbed.
 */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { useState } from 'react';

const home = '/home/me';
const localFile = `${home}/test-transcriber/media/take_wa.mp3`;
const files = new Set<string>();
const mockExists = jest.fn(async (name: string) => files.has(name));
const mockShowMessage = jest.fn();
const mockFetchUrl = jest.fn();
const mockGlobals: Record<string, unknown> = {};
let mockAudioUrl = 'media/take_wa.mp3';
let mockRemoteId: string | undefined;

jest.mock('../../api-variable', () => ({
  isElectron: true,
  API_CONFIG: { offlineData: 'test-transcriber' },
}));
jest.mock('../context/useGlobal', () => ({
  useGlobal: (key: string) => [mockGlobals[key], jest.fn()],
  useGetGlobal: () => (key: string) => mockGlobals[key],
}));
jest.mock('../crud', () => ({
  ...jest.requireActual('./useFetchMediaUrl'),
  remoteId: () => mockRemoteId,
  remoteIdGuid: (_table: string, id: string) => id,
}));
jest.mock('../crud/remoteId', () => ({
  remoteIdGuid: (_table: string, id: string) => id,
}));
jest.mock('./useFetchUrlNow', () => ({ useFetchUrlNow: () => mockFetchUrl }));
jest.mock('../utils', () => ({
  infoMsg: jest.fn(),
  logError: jest.fn(),
  Severity: { error: 'error' },
}));
jest.mock('../hoc/SnackBar', () => ({
  useSnackBar: () => ({ showMessage: mockShowMessage }),
}));
jest.mock('../selector', () => ({
  peerCheckSelector: jest.fn(),
  sharedSelector: jest.fn(),
  mediaTitleSelector: jest.fn(),
}));
jest.mock('react-redux', () => ({
  useSelector: () => ({
    fileNotFound: 'File not found',
    mediaError: 'Media error',
    playPause: 'Play / Pause',
  }),
  shallowEqual: jest.fn(),
}));
jest.mock('../components/HiddenPlayer', () => ({
  __esModule: true,
  default: () => <div data-testid="hiddenplayer" />,
}));

// The modules read window.api when they load
(window as unknown as { api: unknown }).api = {
  exists: mockExists,
  isWindows: async () => false,
  read: jest.fn().mockRejectedValue(new Error('ENOENT')),
};
/* eslint-disable @typescript-eslint/no-require-imports */
const { MediaPlayer } =
  require('../components/MediaPlayer') as typeof import('../components/MediaPlayer');
const { PassagePlayButton } =
  require('../components/Sheet/PassagePlayButton') as typeof import('../components/Sheet/PassagePlayButton');
const { useFetchMediaBlob, BlobStatus } =
  require('./useFetchMediaBlob') as typeof import('./useFetchMediaBlob');
/* eslint-enable @typescript-eslint/no-require-imports */

/** Plays the way the Project Overview sheet does. */
function SheetPlay() {
  const [mediaId, setMediaId] = useState('');
  const [playing, setPlaying] = useState(false);
  return (
    <>
      <button
        onClick={() => {
          setMediaId('m1');
          setPlaying(!playing);
        }}
      >
        {playing ? 'Pause' : 'Play'}
      </button>
      <MediaPlayer
        srcMediaId={mediaId}
        requestPlay={playing}
        onEnded={() => setPlaying(false)}
      />
    </>
  );
}

const clickPlay = () =>
  act(async () => {
    fireEvent.click(screen.getByRole('button'));
  });

describe('playing media whose local file is missing', () => {
  let playSpy: jest.SpyInstance;

  beforeEach(() => {
    localStorage.setItem('home', home);
    jest
      .spyOn(window.HTMLMediaElement.prototype, 'canPlayType')
      .mockReturnValue('probably');
    files.clear();
    mockAudioUrl = 'media/take_wa.mp3';
    mockRemoteId = undefined;
    mockExists.mockImplementation(async (name) => files.has(name));
    mockGlobals.offline = true;
    mockGlobals.memory = {
      cache: {
        query: () => ({
          type: 'mediafile',
          id: 'm1',
          attributes: { audioUrl: mockAudioUrl, contentType: 'audio/mpeg' },
        }),
      },
    };
    playSpy = jest
      .spyOn(window.HTMLMediaElement.prototype, 'play')
      .mockResolvedValue(undefined);
    jest
      .spyOn(window.HTMLMediaElement.prototype, 'pause')
      .mockImplementation(() => {});
  });

  it.each([
    ['Work Alone', 'media/take_wa.mp3'],
    ['team', 'https://x.s3.amazonaws.com/org/plan/take.mp3'],
  ])(
    'says the file is missing on every Play click in a %s project',
    async (_kind, audioUrl) => {
      mockAudioUrl = audioUrl;
      render(<SheetPlay />);
      for (let click = 1; click <= 3; click++) {
        await clickPlay();
        await waitFor(() =>
          expect(mockShowMessage).toHaveBeenCalledTimes(click)
        );
        expect(mockShowMessage).toHaveBeenLastCalledWith('File not found');
        expect(screen.getByRole('button')).toHaveTextContent('Play');
      }
    }
  );

  it('plays on the next click once the file is back', async () => {
    const { container } = render(<SheetPlay />);
    await clickPlay();
    await waitFor(() => expect(mockShowMessage).toHaveBeenCalledTimes(1));
    files.add(localFile);
    await clickPlay();
    await waitFor(() =>
      expect(container.querySelector('audio')).toHaveAttribute(
        'src',
        `file://${localFile}`
      )
    );
    expect(playSpy).toHaveBeenCalled();
    expect(mockShowMessage).toHaveBeenCalledTimes(1);
  });

  it('says so on every click of a passage card play button', async () => {
    render(<PassagePlayButton mediaId="m1" />);
    for (let click = 1; click <= 2; click++) {
      await clickPlay();
      await waitFor(() => expect(mockShowMessage).toHaveBeenCalledTimes(click));
      expect(mockShowMessage).toHaveBeenLastCalledWith('File not found');
      expect(screen.getByTestId('PlayArrowIcon')).toBeInTheDocument();
    }
  });

  it('ends a blob load with the same error instead of waiting forever', async () => {
    const Loader = () => {
      const [state, fetchBlob] = useFetchMediaBlob();
      return (
        <button onClick={() => fetchBlob('m1')}>
          {state.blobStat === BlobStatus.ERROR ? state.error : 'waiting'}
        </button>
      );
    };
    render(<Loader />);
    await clickPlay();
    await waitFor(() =>
      expect(screen.getByRole('button')).toHaveTextContent(/^no offline file/)
    );
  });

  it('downloads the file when online and the server has it', async () => {
    mockGlobals.offline = false;
    mockRemoteId = '42';
    mockFetchUrl.mockResolvedValue('https://server/take.mp3');
    const { container } = render(<SheetPlay />);
    await clickPlay();
    await waitFor(() =>
      expect(container.querySelector('audio')).toHaveAttribute(
        'src',
        'https://server/take.mp3'
      )
    );
    expect(mockShowMessage).not.toHaveBeenCalled();
  });

  it('says the file is missing when online but the server never had it', async () => {
    mockGlobals.offline = false;
    render(<SheetPlay />);
    await clickPlay();
    await waitFor(() =>
      expect(mockShowMessage).toHaveBeenCalledWith('File not found')
    );
    expect(mockFetchUrl).not.toHaveBeenCalled();
  });

  it('says why when the server fetch fails', async () => {
    mockGlobals.offline = false;
    mockRemoteId = '42';
    mockFetchUrl.mockRejectedValue(new Error('network down'));
    render(<SheetPlay />);
    await clickPlay();
    await waitFor(() =>
      expect(mockShowMessage).toHaveBeenCalledWith(
        expect.stringMatching(/^network down/)
      )
    );
    expect(screen.getByRole('button')).toHaveTextContent('Play');
  });

  describe('when the local lookup fails but the server has the file', () => {
    beforeEach(() => {
      mockGlobals.offline = false;
      mockRemoteId = '42';
      mockExists.mockRejectedValue(new Error('ipc failed'));
      mockFetchUrl.mockResolvedValue('https://server/take.mp3');
    });

    it('plays the server copy without an error', async () => {
      const { container } = render(<SheetPlay />);
      await clickPlay();
      await waitFor(() =>
        expect(container.querySelector('audio')).toHaveAttribute(
          'src',
          'https://server/take.mp3'
        )
      );
      expect(mockShowMessage).not.toHaveBeenCalled();
    });

    it('loads the blob from the server copy', async () => {
      // A real download takes a while, so the hook renders in between
      mockFetchUrl.mockImplementation(
        () =>
          new Promise((resolve) =>
            setTimeout(() => resolve('https://server/take.mp3'), 50)
          )
      );
      const fetchSpy = jest.fn(async () => ({
        ok: true,
        blob: async () => new Blob(['a'], { type: 'audio/mpeg' }),
      }));
      (global as unknown as { fetch: unknown }).fetch = fetchSpy;
      const Loader = () => {
        const [state, fetchBlob] = useFetchMediaBlob();
        return (
          <button onClick={() => fetchBlob('m1')}>
            {state.blobStat === BlobStatus.FETCHED ? 'loaded' : state.error}
          </button>
        );
      };
      render(<Loader />);
      await clickPlay();
      await waitFor(() =>
        expect(screen.getByRole('button')).toHaveTextContent('loaded')
      );
      expect(fetchSpy).toHaveBeenCalledWith('https://server/take.mp3');
    });
  });
});
