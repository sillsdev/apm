import { act, render, waitFor } from '@testing-library/react';
import ClauseAudioPlayer from './ClauseAudioPlayer';

const mockShowMessage = jest.fn();
const mockLoadBlob = jest.fn(async (_url: string) => new Blob(['a']));
const missingId = 'c1';

jest.mock('../../WSAudioPlayer', () => ({
  __esModule: true,
  default: () => <div data-testid="ws" />,
}));
jest.mock('../../../context/useGlobal', () => ({
  useGlobal: () => [undefined, jest.fn()],
}));
jest.mock('../../../crud', () => {
  const { useState } = jest.requireActual<typeof import('react')>('react');
  const MediaSt = { IDLE: 0, PENDING: 1, FETCHED: 2, ERROR: 3 };
  return {
    MediaSt,
    // Settles on the next render, as the real hook's reducer does
    useFetchMediaUrl: () => {
      const [mediaState, setMediaState] = useState({
        status: MediaSt.IDLE,
        id: '',
        url: '',
        error: '',
      });
      const fetchMediaUrl = ({ id }: { id: string }) =>
        setMediaState(
          id === missingId
            ? {
                status: MediaSt.ERROR,
                id,
                url: '',
                error: `no offline file ${id}`,
              }
            : {
                status: MediaSt.FETCHED,
                id,
                url: `http://audio/${id}`,
                error: '',
              }
        );
      return { fetchMediaUrl, mediaState };
    },
  };
});
jest.mock('../../../utils', () => ({
  loadBlobAsync: (url: string) => mockLoadBlob(url),
  waitForIt: jest.requireActual<typeof import('../../../utils/waitForIt')>(
    '../../../utils/waitForIt'
  ).waitForIt,
}));
jest.mock('../../../hoc/SnackBar', () => ({
  useSnackBar: () => ({ showMessage: mockShowMessage }),
}));
jest.mock('react-redux', () => ({
  useSelector: () => ({
    fileNotFound: 'File not found',
    mediaError: 'Media error',
  }),
  shallowEqual: jest.fn(),
}));
jest.mock('../../../selector', () => ({ sharedSelector: jest.fn() }));

const player = (mediaId: string) => (
  <ClauseAudioPlayer
    mediaId={mediaId}
    playKey={0}
    onPlaybackComplete={jest.fn()}
  />
);

describe('ClauseAudioPlayer', () => {
  it("loads the next clause even though the previous clause's audio was missing", async () => {
    const { rerender } = render(player(missingId));
    await waitFor(
      () => expect(mockShowMessage).toHaveBeenCalledWith('File not found'),
      { timeout: 3000 }
    );

    await act(async () => {
      rerender(player('c2'));
    });
    await waitFor(
      () => expect(mockLoadBlob).toHaveBeenCalledWith('http://audio/c2'),
      { timeout: 3000 }
    );
    expect(mockShowMessage).toHaveBeenCalledTimes(1);
  });
});
